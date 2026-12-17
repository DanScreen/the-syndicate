import assert from "node:assert/strict";
import { test } from "node:test";
import { generateInviteCode } from "./invite-code";

test("generateInviteCode returns 8 characters from the unambiguous alphabet", () => {
  for (let i = 0; i < 200; i++) {
    assert.match(generateInviteCode(), /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  }
});
