import { prisma } from "@tiki-acca/database";
import bcrypt from "bcryptjs";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { signInSchema } from "@tiki-acca/shared";
import { resolveUserRole } from "@/lib/admin/auth";
import { authConfig } from "@/lib/auth.config";
import { normalizeEmail } from "@/lib/auth-email";
import { recordAnalyticsEventAsync } from "@/lib/analytics";
import { passwordFingerprint } from "@/lib/password-fingerprint";
import { clientIpFrom, isRateLimited } from "@/lib/rate-limit";

/** Sign-in attempts per IP per window — checked before any bcrypt work. */
const SIGN_IN_LIMIT = 10;
const SIGN_IN_WINDOW_MS = 5 * 60 * 1000;
/** Per-account cap so a botnet of IPs cannot brute-force one password. */
const EMAIL_LIMIT = 10;
const EMAIL_WINDOW_MS = 15 * 60_000;

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    async jwt({ token, user }) {
      if (user) {
        token.sub = user.id;
        token.id = user.id;
        token.firstName = user.firstName;
        token.role = user.role ?? "user";
        token.isEmailVerified = user.isEmailVerified;
        token.pwd = user.pwd;
        return token;
      }

      // Refreshed from the DB on every node-side call so role changes and
      // email verification take effect without re-login.
      const userId = (token.id ?? token.sub) as string | undefined;
      if (userId) {
        const current = await prisma.user.findUnique({
          where: { id: userId },
          select: {
            role: true,
            email: true,
            emailVerifiedAt: true,
            passwordHash: true,
          },
        });
        // Deleted user, or password changed since this token was issued:
        // returning null ends the session (Auth.js clears the cookie).
        if (!current) return null;
        const fingerprint = passwordFingerprint(current.passwordHash);
        if (token.pwd && token.pwd !== fingerprint) return null;
        // Tokens issued before this check have no pwd; adopt the current one.
        token.pwd = fingerprint;
        token.role = await resolveUserRole(
          userId,
          current.email,
          current.role,
          current.emailVerifiedAt != null
        );
        token.email = current.email;
        token.isEmailVerified = current.emailVerifiedAt !== null;
      }

      return token;
    },
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        try {
          // Throttle before schema/DB/bcrypt — bcrypt at cost 10 is the
          // expensive step a flood would exploit.
          const ip = clientIpFrom(request.headers);
          if (isRateLimited(`sign-in:${ip}`, SIGN_IN_LIMIT, SIGN_IN_WINDOW_MS)) {
            return null;
          }

          const parsed = signInSchema.safeParse(credentials);
          if (!parsed.success) return null;

          const email = normalizeEmail(parsed.data.email);
          if (
            isRateLimited(
              `sign-in-email:${email.toLowerCase()}`,
              EMAIL_LIMIT,
              EMAIL_WINDOW_MS
            )
          ) {
            return null;
          }
          const user = await prisma.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
          });
          if (!user) return null;

          const valid = await bcrypt.compare(
            parsed.data.password,
            user.passwordHash
          );
          if (!valid) return null;

          const role = await resolveUserRole(
            user.id,
            user.email,
            user.role,
            user.emailVerifiedAt != null
          );
          recordAnalyticsEventAsync({
            type: "login",
            userId: user.id,
            channel: "web",
          });

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            firstName: user.firstName,
            role,
            isEmailVerified: user.emailVerifiedAt !== null,
            pwd: passwordFingerprint(user.passwordHash),
          };
        } catch (err) {
          console.error("[auth] authorize failed", err);
          return null;
        }
      },
    }),
  ],
});
