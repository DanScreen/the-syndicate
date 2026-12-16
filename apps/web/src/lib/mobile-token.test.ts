import assert from "node:assert/strict";
import { test } from "node:test";
import { SignJWT } from "jose";
import { verifyMobileToken } from "./mobile-token";

// Same fallback secret as mobile-token.ts when AUTH_SECRET is unset (tests).
const secret = new TextEncoder().encode(
  process.env.AUTH_SECRET ?? "dev-secret-change-in-production-tiki-acca-2026"
);
const claims = { id: "no-such-user", email: "a@b.co", name: "A" };
const DAY = 24 * 60 * 60;

async function legacy(iat: number | null, exp: number | null): Promise<string> {
  const jwt = new SignJWT(claims).setProtectedHeader({ alg: "HS256" });
  if (iat !== null) jwt.setIssuedAt(iat);
  if (exp !== null) jwt.setExpirationTime(exp);
  return jwt.sign(secret);
}

const now = () => Math.floor(Date.now() / 1000);

test("a legacy JWT with no expiry is refused", async () => {
  await assert.rejects(verifyMobileToken(await legacy(now(), null)));
});

test("a legacy JWT with no issued-at is refused", async () => {
  await assert.rejects(verifyMobileToken(await legacy(null, now() + DAY)));
});

test("a legacy JWT valid for longer than 30 days is refused", async () => {
  await assert.rejects(
    verifyMobileToken(await legacy(now(), now() + 31 * DAY)),
    /lifetime/
  );
});

test("an expired legacy JWT is refused", async () => {
  await assert.rejects(
    verifyMobileToken(await legacy(now() - 31 * DAY, now() - DAY)),
    /exp/
  );
});

test("a 30-day legacy JWT passes the claim checks and reaches the user lookup", async () => {
  await assert.rejects(
    verifyMobileToken(await legacy(now(), now() + 30 * DAY)),
    /Unknown user/
  );
});
