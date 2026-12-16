import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { postMessageSchema } from "./chat";
import { adminSettleRoundSchema, createGroupSchema, joinGroupSchema, signUpSchema } from "./schemas";

// Every string limit counts UTF-16 units, as Zod 3 did, not Zod 4.6's code
// points. An emoji such as 🔥 is one code point and two units.

function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  assert.equal(result.success, false);
  return result.error!.issues.map((issue) => issue.message);
}

describe("string limits count UTF-16 units", () => {
  it("lets two emoji clear a three-character minimum", () => {
    assert.equal(createGroupSchema.safeParse({ name: "🔥🔥" }).success, true);
  });

  it("still refuses one emoji under a three-character minimum", () => {
    assert.deepEqual(messages(createGroupSchema.safeParse({ name: "🔥" })), [
      "String must contain at least 3 character(s)",
    ]);
  });

  it("counts an emoji as two towards a maximum", () => {
    assert.equal(createGroupSchema.safeParse({ name: "🔥".repeat(30) }).success, true);
    assert.deepEqual(messages(createGroupSchema.safeParse({ name: "a" + "🔥".repeat(30) })), [
      "String must contain at most 60 character(s)",
    ]);
  });

  it("measures a password in units", () => {
    const base = { firstName: "Sam", lastName: "Carter", email: "sam@gmail.com", confirmedAdult: true };
    assert.equal(signUpSchema.safeParse({ ...base, password: "🔑🔑🔑🔑" }).success, true);
    assert.equal(signUpSchema.safeParse({ ...base, password: "🔑🔑🔑" }).success, false);
  });

  it("measures a chat message after trimming", () => {
    assert.deepEqual(messages(postMessageSchema.safeParse({ body: "   " })), [
      "String must contain at least 1 character(s)",
    ]);
  });

  it("keeps the Zod 3 wording for a short invite code", () => {
    assert.deepEqual(messages(joinGroupSchema.safeParse({ inviteCode: "abc" })), [
      "String must contain at least 6 character(s)",
    ]);
  });
});

describe("a value of the wrong type gets one error", () => {
  it("does not measure an array sent as a string", () => {
    assert.deepEqual(messages(createGroupSchema.safeParse({ name: [] })), ["Expected string, received array"]);
  });

  it("does not measure a string sent as an array", () => {
    assert.deepEqual(messages(adminSettleRoundSchema.safeParse({ legOutcomes: "" })), [
      "Expected array, received string",
    ]);
  });

  it("still refuses an empty array", () => {
    assert.deepEqual(messages(adminSettleRoundSchema.safeParse({ legOutcomes: [] })), [
      "Array must contain at least 1 element(s)",
    ]);
  });
});
