import { z } from "zod";
import { maxChars, minChars, minItems } from "./zod-messages";
import {
  DEFAULT_LEGS_PER_MEMBER,
  DEFAULT_MAX_ACTIVE_BETS,
  LEGS_PER_MEMBER_OPTIONS,
  MAX_ACTIVE_BETS_OPTIONS,
} from "./constants";
import { containsProfanity } from "./profanity";
import { isValidDateOfBirth, meetsMinimumAge, MIN_SIGN_UP_AGE } from "./age";
import { signUpEmailSchema } from "./email";
import { copy } from "./copy";

export const signUpSchema = z.object({
  firstName: z
    .string()
    .trim()
    .check(minChars(1), maxChars(40))
    .refine((v) => !containsProfanity(v), {
      message: "Please choose a different first name",
    }),
  lastName: z
    .string()
    .trim()
    .check(minChars(1), maxChars(40))
    .refine((v) => !containsProfanity(v), {
      message: "Please choose a different last name",
    }),
  email: signUpEmailSchema,
  password: z.string().check(minChars(8), maxChars(100)),
  /**
   * The user ticked "I confirm I'm 18 or over" (unticked by default, on both
   * apps). Self-declared, like the date of birth it replaced: App Review
   * rejected a required date of birth under Guideline 5.1.1 (data collection).
   */
  confirmedAdult: z.boolean().optional(),
  /**
   * Legacy: app builds before 1.1.2 send a `YYYY-MM-DD` date of birth instead
   * of `confirmedAdult`. An 18+ date still counts as the confirmation so those
   * builds can sign up, but it is never stored.
   */
  dateOfBirth: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.confirmedAdult === true) return;
  if (data.dateOfBirth !== undefined) {
    if (!isValidDateOfBirth(data.dateOfBirth)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dateOfBirth"],
        message: "Enter a valid date of birth",
      });
    } else if (!meetsMinimumAge(data.dateOfBirth)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dateOfBirth"],
        message: `You must be at least ${MIN_SIGN_UP_AGE} to sign up`,
      });
    }
    return;
  }
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: ["confirmedAdult"],
    message: copy.signUp.adultConfirmationRequired,
  });
});

/** Full display name stored on User.name for groups, emails, and leaderboards. */
export function formatDisplayName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.replace(/\s+/g, " ").trim();
}

export const signInSchema = z.object({
  email: z.string().email(),
  password: z.string().check(minChars(1)),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({
  token: z.string().check(minChars(1)),
  password: z.string().check(minChars(8), maxChars(100)),
});

export const verifyEmailSchema = z.object({
  token: z.string().check(minChars(1)),
});

/** Unverified accounts only — fixes a typo'd sign-up address. */
export const changeUnverifiedEmailSchema = z.object({
  email: signUpEmailSchema,
  password: z.string().check(minChars(1)),
});

/** Platform admin correcting an unverified user's address (no password). */
export const adminCorrectEmailSchema = z.object({
  email: signUpEmailSchema,
});

export const legsPerMemberSchema = z
  .number()
  // Zod 4's `.int()` aborts the chain; a refine keeps the range message beside it, as Zod 3 did.
  .refine((n) => Number.isInteger(n), { message: "Expected integer, received float" })
  .refine(
    (n): n is (typeof LEGS_PER_MEMBER_OPTIONS)[number] =>
      (LEGS_PER_MEMBER_OPTIONS as readonly number[]).includes(n),
    { message: "legsPerMember must be 1, 2, or 3", when: (p) => typeof p.value === "number" }
  );

export const maxActiveBetsSchema = z
  .number()
  // Zod 4's `.int()` aborts the chain; a refine keeps the range message beside it, as Zod 3 did.
  .refine((n) => Number.isInteger(n), { message: "Expected integer, received float" })
  .refine(
    (n): n is (typeof MAX_ACTIVE_BETS_OPTIONS)[number] =>
      (MAX_ACTIVE_BETS_OPTIONS as readonly number[]).includes(n),
    { message: "maxActiveBets must be between 1 and 5", when: (p) => typeof p.value === "number" }
  );

export const createGroupSchema = z.object({
  name: z
    .string()
    .check(minChars(3), maxChars(60))
    .refine((v) => !containsProfanity(v), {
      message: "Please choose a different group name",
    }),
  legsPerMember: legsPerMemberSchema.optional().default(DEFAULT_LEGS_PER_MEMBER),
  maxActiveBets: maxActiveBetsSchema
    .optional()
    .default(DEFAULT_MAX_ACTIVE_BETS),
});

export const updateGroupSettingsSchema = z.object({
  legsPerMember: legsPerMemberSchema.optional(),
  maxActiveBets: maxActiveBetsSchema.optional(),
}).refine(
  (value) => value.legsPerMember !== undefined || value.maxActiveBets !== undefined,
  { message: "At least one group setting is required" }
);

/**
 * `GET /api/groups/[id]/history` paging. Without `limit` every settled bet is
 * returned (older app builds rely on that); `before` is the last round id shown.
 */
export const groupHistoryQuerySchema = z.object({
  before: z.string().check(minChars(1)).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const joinGroupSchema = z.object({
  inviteCode: z.string().check(minChars(6), maxChars(12)),
});

export const submitLegSchema = z.object({
  roundId: z.string(),
  competitionId: z.string(),
  fixtureId: z.string(),
  marketType: z.string(),
  selectionId: z.string(),
});

/** Editing an existing leg — same pick shape as submit; the leg id comes from the URL. */
export const editLegSchema = submitLegSchema.omit({ roundId: true });

export const updateCompetitionSettingSchema = z.object({
  competitionId: z.string(),
  enabled: z.boolean(),
});

export const updateEstimatedOddsSettingSchema = z.object({
  enabled: z.boolean(),
});

/** Platform-admin manual settlement — outcomes must cover every leg in the round. */
export const adminSettleRoundSchema = z.object({
  legOutcomes: z
    .array(
      z.object({
        legId: z.string(),
        outcome: z.enum(["won", "lost", "void"]),
      })
    )
    .check(minItems(1)),
});

/** Admin override of a synced match score (locks the row against feed overwrites). */
export const adminOverrideMatchScoreSchema = z.object({
  homeGoals: z.number().int().min(0).max(99),
  awayGoals: z.number().int().min(0).max(99),
  status: z.enum(["FINISHED", "POSTPONED", "CANCELLED", "SUSPENDED", "AWARDED"]).optional(),
  /** Default true — stop the cron overwriting this score. */
  lockScore: z.boolean().optional().default(true),
});

/** Admin correction of an already-resolved (or still pending) leg outcome. */
export const adminCorrectLegOutcomeSchema = z.object({
  outcome: z.enum(["won", "lost", "void"]),
});

export const pushTokenSchema = z.object({
  token: z.string().check(minChars(10)),
  platform: z.enum(["ios", "android"]),
});

export const deletePushTokenSchema = z.object({
  token: z.string().check(minChars(10)).optional(),
});

export const notificationPreferencesSchema = z.object({
  emailPickReminder: z.boolean().optional(),
  emailRoundLocked: z.boolean().optional(),
  emailRoundSettled: z.boolean().optional(),
  pushPickReminder: z.boolean().optional(),
  pushRoundLocked: z.boolean().optional(),
  pushRoundSettled: z.boolean().optional(),
  pushChat: z.boolean().optional(),
});

/** `PATCH /api/user` — account settings changed from Account. */
export const updateUserSettingsSchema = z.object({
  showOnLeaderboards: z.boolean(),
});

export const leaderboardPeriodSchema = z
  .enum(["season", "month", "all"])
  .default("season");

export type UpdateUserSettingsInput = z.infer<typeof updateUserSettingsSchema>;
export type SignUpInput = z.infer<typeof signUpSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ChangeUnverifiedEmailInput = z.infer<typeof changeUnverifiedEmailSchema>;
export type AdminCorrectEmailInput = z.infer<typeof adminCorrectEmailSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupSettingsInput = z.infer<typeof updateGroupSettingsSchema>;
export type JoinGroupInput = z.infer<typeof joinGroupSchema>;
export type SubmitLegInput = z.infer<typeof submitLegSchema>;
export type EditLegInput = z.infer<typeof editLegSchema>;
