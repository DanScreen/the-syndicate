import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { signUpSchema } from "./schemas";

const base = {
  firstName: "Sam",
  lastName: "Carter",
  email: "sam@gmail.com",
  password: "correct-horse",
};

function fieldErrors(input: unknown) {
  const result = signUpSchema.safeParse(input);
  assert.equal(result.success, false);
  return result.error!.flatten().fieldErrors as Record<string, string[] | undefined>;
}

describe("signUpSchema 18+ confirmation", () => {
  it("accepts a ticked 18+ confirmation without a date of birth", () => {
    const result = signUpSchema.safeParse({ ...base, confirmedAdult: true });
    assert.equal(result.success, true);
  });

  it("rejects a missing or unticked confirmation", () => {
    assert.deepEqual(fieldErrors(base).confirmedAdult, [
      "Please confirm you're 18 or over to sign up",
    ]);
    assert.ok(fieldErrors({ ...base, confirmedAdult: false }).confirmedAdult);
  });

  it("still accepts an 18+ date of birth from older app builds", () => {
    const result = signUpSchema.safeParse({ ...base, dateOfBirth: "1990-05-17" });
    assert.equal(result.success, true);
  });

  it("rejects an under-18 or invalid legacy date of birth", () => {
    const nextYear = new Date().getFullYear() + 1;
    assert.deepEqual(fieldErrors({ ...base, dateOfBirth: `${nextYear - 10}-01-01` }).dateOfBirth, [
      "You must be at least 18 to sign up",
    ]);
    assert.deepEqual(fieldErrors({ ...base, dateOfBirth: "2001-02-29" }).dateOfBirth, [
      "Enter a valid date of birth",
    ]);
  });
});
