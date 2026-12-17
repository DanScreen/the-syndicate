import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { requireCronSecret, secretsMatch } from "./internal-auth";

const original = process.env.CRON_SECRET;
afterEach(() => {
  if (original === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = original;
});

const req = (auth?: string) =>
  new Request("http://x", { headers: auth ? { authorization: auth } : {} });

test("secretsMatch compares exactly", () => {
  assert.equal(secretsMatch("abc", "abc"), true);
  assert.equal(secretsMatch("abc", "abd"), false);
  assert.equal(secretsMatch("abc", "abcd"), false);
});

test("requireCronSecret accepts the right secret and rejects wrong or missing", () => {
  process.env.CRON_SECRET = "s3cret";
  assert.equal(requireCronSecret(req("Bearer s3cret")), null);
  assert.equal(requireCronSecret(req("Bearer nope"))?.status, 401);
  assert.equal(requireCronSecret(req())?.status, 401);
});

test("requireCronSecret rejects when the secret is unset", () => {
  delete process.env.CRON_SECRET;
  assert.equal(requireCronSecret(req("Bearer undefined"))?.status, 503);
  assert.equal(requireCronSecret(req())?.status, 503);
});
