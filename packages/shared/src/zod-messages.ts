import { z } from "zod";

/**
 * Zod 4 reworded every built-in validation message ("Required" became
 * "Invalid input: expected string, received undefined", and so on). Those
 * messages reach people: the API returns them in `error.fieldErrors` /
 * `formErrors`, and both apps show them. This keeps the Zod 3 wording so the
 * move to Zod 4 changed nothing a user or a client can see.
 *
 * Only a schema's built-in message is affected; an explicit `message` on a
 * check or refinement always wins. Imported for its side effect by every
 * module in this package that builds a schema, and Zod's config is global, so
 * it applies to any schema in the same process.
 */

/** Zod 3's name for the type of `input` (`getParsedType`). */
function parsedType(input: unknown): string {
  switch (typeof input) {
    case "undefined":
      return "undefined";
    case "string":
      return "string";
    case "number":
      return Number.isNaN(input) ? "nan" : "number";
    case "boolean":
      return "boolean";
    case "function":
      return "function";
    case "bigint":
      return "bigint";
    case "symbol":
      return "symbol";
    default:
      if (input === null) return "null";
      if (Array.isArray(input)) return "array";
      if (input instanceof Promise) return "promise";
      if (input instanceof Map) return "map";
      if (input instanceof Set) return "set";
      if (input instanceof Date) return "date";
      return "object";
  }
}

/** Zod 3's `joinValues`: strings quoted, everything else as is, ` | ` between. */
function joinValues(values: readonly unknown[], separator = " | "): string {
  return values.map((v) => (typeof v === "string" ? `'${v}'` : String(v))).join(separator);
}

function invalidType(expected: string, input: unknown): string {
  const received = parsedType(input);
  return received === "undefined" ? "Required" : `Expected ${expected}, received ${received}`;
}

function zod3Message(iss: z.core.$ZodRawIssue): string | undefined {
  switch (iss.code) {
    case "invalid_type":
      // Zod 3 reported a non-integer number to `.int()` as "received float".
      if (iss.expected === "int" && typeof iss.input === "number" && Number.isFinite(iss.input)) {
        return "Expected integer, received float";
      }
      return invalidType(iss.expected === "int" ? "integer" : iss.expected, iss.input);
    case "invalid_value": {
      const values = iss.values;
      // Zod 3 reported a wrong *type* for an enum or literal separately from a
      // wrong value, with the options as the "expected" type.
      if (values.length > 0 && values.every((v) => typeof v === typeof values[0]) && typeof iss.input !== typeof values[0]) {
        return invalidType(joinValues(values), iss.input);
      }
      return `Invalid enum value. Expected ${joinValues(values)}, received '${String(iss.input)}'`;
    }
    case "too_small": {
      const min = String(iss.minimum);
      const inclusive = iss.inclusive;
      switch (iss.origin) {
        case "string":
          return `String must contain ${inclusive ? "at least" : "over"} ${min} character(s)`;
        case "array":
        case "set":
          return `${iss.origin === "set" ? "Set" : "Array"} must contain ${inclusive ? "at least" : "more than"} ${min} element(s)`;
        case "number":
        case "int":
          return `Number must be greater than ${inclusive ? "or equal to " : ""}${min}`;
        case "bigint":
          return `Number must be greater than ${inclusive ? "or equal to " : ""}${min}`;
        default:
          return "Invalid input";
      }
    }
    case "too_big": {
      const max = String(iss.maximum);
      const inclusive = iss.inclusive;
      switch (iss.origin) {
        case "string":
          return `String must contain ${inclusive ? "at most" : "under"} ${max} character(s)`;
        case "array":
        case "set":
          return `${iss.origin === "set" ? "Set" : "Array"} must contain ${inclusive ? "at most" : "less than"} ${max} element(s)`;
        case "number":
        case "int":
        case "bigint":
          return `Number must be less than ${inclusive ? "or equal to " : ""}${max}`;
        default:
          return "Invalid input";
      }
    }
    case "invalid_format":
      return iss.format === "regex" ? "Invalid" : `Invalid ${iss.format}`;
    case "not_multiple_of":
      return `Number must be a multiple of ${iss.divisor}`;
    case "unrecognized_keys":
      return `Unrecognized key(s) in object: ${joinValues(iss.keys, ", ")}`;
    default:
      return undefined;
  }
}

z.config({ customError: zod3Message });

/**
 * Zod 3's string `.min(n)` / `.max(n)`. Zod 4.6 counts a string's length in
 * Unicode code points where Zod 3 counted UTF-16 units, so an emoji, which is
 * one code point and two units, moved every limit: a group called "🔥🔥" (four
 * units, two code points) passed `.min(3)` before and failed it after, and
 * `.max(60)` let through 120 units of emoji. Zod 4's length check also runs on
 * any value with a `length`, so an array sent where a string belongs got a
 * second "Array must contain…" error that Zod 3 never gave.
 *
 * These checks count `String.length` and run only once the value is known to
 * be a string, as Zod 3 did. They raise Zod's own `too_small` / `too_big`
 * issue, so the message above applies unchanged. Use them for every string
 * length limit: `z.string().check(minChars(3), maxChars(60))`.
 */
export function minChars(minimum: number): z.core.CheckFn<string> {
  return (ctx) => {
    if (ctx.value.length >= minimum) return;
    ctx.issues.push({
      code: "too_small",
      origin: "string",
      minimum,
      inclusive: true,
      input: ctx.value,
      continue: true,
    });
  };
}

/** Zod 3's string `.max(n)`, counted in UTF-16 units; see {@link minChars}. */
export function maxChars(maximum: number): z.core.CheckFn<string> {
  return (ctx) => {
    if (ctx.value.length <= maximum) return;
    ctx.issues.push({
      code: "too_big",
      origin: "string",
      maximum,
      inclusive: true,
      input: ctx.value,
      continue: true,
    });
  };
}

/**
 * Zod 3's array `.min(n)`: measured only once the value is known to be an
 * array, so a string sent in its place gets the one "Expected array" error.
 */
export function minItems(minimum: number): z.core.CheckFn<unknown[]> {
  return (ctx) => {
    if (ctx.value.length >= minimum) return;
    ctx.issues.push({
      code: "too_small",
      origin: "array",
      minimum,
      inclusive: true,
      input: ctx.value,
      continue: true,
    });
  };
}
