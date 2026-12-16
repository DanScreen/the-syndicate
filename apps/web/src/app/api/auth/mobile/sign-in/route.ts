import { createMobileToken } from "@/lib/mobile-token";
import { serialized } from "@/lib/api-response";
import type { MobileSignInResponse } from "@tiki-acca/shared";
import { resolveUserRole } from "@/lib/admin/auth";
import { normalizeEmail } from "@/lib/auth-email";
import { recordAnalyticsEventAsync } from "@/lib/analytics";
import { clientIpFrom, isRateLimited, retryAfterSeconds } from "@/lib/rate-limit";
import { prisma } from "@tiki-acca/database";
import bcrypt from "bcryptjs";
import { signInSchema } from "@tiki-acca/shared";
import { NextResponse } from "next/server";

const SIGN_IN_LIMIT = 10;
const SIGN_IN_WINDOW_MS = 5 * 60 * 1000;
/** Per-account cap so a botnet of IPs cannot brute-force one password. */
const EMAIL_LIMIT = 10;
const EMAIL_WINDOW_MS = 15 * 60_000;

export async function POST(request: Request) {
  try {
    const key = `mobile-sign-in:${clientIpFrom(request.headers)}`;
    if (isRateLimited(key, SIGN_IN_LIMIT, SIGN_IN_WINDOW_MS)) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds(key)) } }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = signInSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const email = normalizeEmail(parsed.data.email);
    const emailKey = `sign-in-email:${email.toLowerCase()}`;
    if (isRateLimited(emailKey, EMAIL_LIMIT, EMAIL_WINDOW_MS)) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(retryAfterSeconds(emailKey)) } }
      );
    }
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
    if (!user) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
    }

    await resolveUserRole(user.id, user.email, user.role, user.emailVerifiedAt != null);
    recordAnalyticsEventAsync({
      type: "login",
      userId: user.id,
      channel: "mobile",
    });

    const token = await createMobileToken({ id: user.id });

    return NextResponse.json(
      serialized({
        token,
        user: {
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          name: user.name,
          email: user.email,
          emailVerified: user.emailVerifiedAt !== null,
        },
      }) satisfies MobileSignInResponse
    );
  } catch {
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
