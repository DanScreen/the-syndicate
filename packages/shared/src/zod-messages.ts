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
