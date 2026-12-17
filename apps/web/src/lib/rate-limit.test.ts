import assert from "node:assert/strict";
import { test } from "node:test";
import { clientIpFrom } from "./rate-limit";

test("clientIpFrom ignores a spoofed leading x-forwarded-for entry", () => {
  const h = new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" });
  assert.equal(clientIpFrom(h), "203.0.113.9");
});

test("clientIpFrom prefers cf-connecting-ip and falls back to unknown", () => {
  assert.equal(
    clientIpFrom(new Headers({ "cf-connecting-ip": "198.51.100.1", "x-forwarded-for": "1.1.1.1" })),
    "198.51.100.1"
  );
  assert.equal(clientIpFrom(new Headers()), "unknown");
});
