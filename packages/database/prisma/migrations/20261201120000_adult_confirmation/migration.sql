-- Sign-up now asks users to confirm they're 18 or over instead of entering a
-- date of birth (App Review Guideline 5.1.1). Null for accounts created before.
ALTER TABLE "User" ADD COLUMN "adultConfirmedAt" TIMESTAMP(3);
