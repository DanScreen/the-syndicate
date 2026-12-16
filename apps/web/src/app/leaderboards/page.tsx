import { AppHeader } from "@/components/layout/header";
import { PublicLeaderboards } from "@/components/leaderboards/public-leaderboards";
import { auth } from "@/lib/auth";
import { greetingFirstName } from "@/lib/user-display";
import { copy } from "@tiki-acca/shared";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Leaderboards",
  robots: { index: false, follow: false },
};

export default async function LeaderboardsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  return (
    <div className="min-h-screen">
      <AppHeader userName={greetingFirstName(session.user)} />
      <main className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-display text-2xl font-bold">{copy.leaderboards.title}</h1>
        <p className="mt-1 text-sm text-muted">{copy.leaderboards.subtitle}</p>
        <PublicLeaderboards />
      </main>
    </div>
  );
}
