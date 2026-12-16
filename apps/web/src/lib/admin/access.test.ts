import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { canOpenAdminPages, isAdminEmail } from "./access";

describe("admin access", () => {
  let saved: string | undefined;
  beforeEach(() => {
    saved = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = " Boss@Example.com , ops@example.com";
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = saved;
  });

  it("matches ADMIN_EMAILS ignoring case and spaces", () => {
    assert.equal(isAdminEmail("boss@example.com"), true);
    assert.equal(isAdminEmail("  OPS@example.com "), true);
    assert.equal(isAdminEmail("someone@example.com"), false);
  });

  it("keeps an unverified admin out of the admin pages", () => {
    assert.equal(canOpenAdminPages("admin", false), false);
  });

  it("lets a verified admin in and keeps users out", () => {
    assert.equal(canOpenAdminPages("admin", true), true);
    assert.equal(canOpenAdminPages("user", true), false);
  });
});
