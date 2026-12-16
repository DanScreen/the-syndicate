import assert from "node:assert/strict";
import { test } from "node:test";
import { passwordFingerprint } from "./password-fingerprint";

test("passwordFingerprint is stable, 16 hex chars and differs per hash", () => {
  const a = passwordFingerprint("$2a$10$abc");
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.equal(a, passwordFingerprint("$2a$10$abc"));
  assert.notEqual(a, passwordFingerprint("$2a$10$abd"));
});
