-- Public leaderboards (`/leaderboards`): players can hide their name and
-- picture from other users. On by default; off shows them as "Player #N".
ALTER TABLE "User" ADD COLUMN "showOnLeaderboards" BOOLEAN NOT NULL DEFAULT true;
