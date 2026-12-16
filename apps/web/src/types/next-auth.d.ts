import type { DefaultSession } from "next-auth";
import type { UserRole } from "@tiki-acca/shared";

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & {
      id: string;
      firstName?: string;
      role?: UserRole;
      /** Undefined only on cookies issued before verification shipped. */
      isEmailVerified?: boolean;
    };
  }

  interface User {
    firstName?: string;
    role?: UserRole;
    isEmailVerified?: boolean;
    /** Password fingerprint, copied into the JWT at sign-in. */
    pwd?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    firstName?: string;
    role?: UserRole;
    isEmailVerified?: boolean;
    /** Fingerprint of the password hash the session was issued under. */
    pwd?: string;
  }
}
