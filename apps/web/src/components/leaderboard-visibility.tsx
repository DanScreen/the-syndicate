"use client";

import { apiFetcher } from "@/lib/api-client";
import { useLeaderboardVisibility } from "@tiki-acca/client";
import { copy } from "@tiki-acca/shared";

/** Account switch: "Show me on public leaderboards" (`PATCH /api/user`). */
export function LeaderboardVisibility() {
  const { visible, saving, error, update } = useLeaderboardVisibility(apiFetcher);

  return (
    <section id="leaderboards" className="mt-10 scroll-mt-24">
      <h2 className="text-xl font-semibold">{copy.leaderboards.title}</h2>
      <label className="mt-4 flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-border bg-card px-4 py-3">
        <div>
          <p className="text-sm font-medium">{copy.leaderboards.visibilityTitle}</p>
          <p className="mt-1 text-xs text-muted">{copy.leaderboards.visibilityBody}</p>
        </div>
        <input
          type="checkbox"
          data-testid="leaderboard-visibility"
          checked={visible ?? true}
          disabled={visible === null || saving}
          onChange={(e) => void update(e.target.checked)}
          className="mt-1 h-4 w-4 accent-accent"
        />
      </label>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </section>
  );
}
