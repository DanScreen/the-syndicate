import {
  copy,
  type LeaderboardPeriod,
  type LeaderboardsResponse,
  type UpdateUserResponse,
} from "@tiki-acca/shared";
import { useCallback, useEffect, useState } from "react";
import type { ApiFetcher } from "./api";

/** Global player + group leaderboards for one period — the Leaderboards page on web and mobile. */
export function useLeaderboards(fetcher: ApiFetcher, period: LeaderboardPeriod) {
  const [data, setData] = useState<LeaderboardsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetcher<LeaderboardsResponse>(`/api/leaderboards?period=${encodeURIComponent(period)}`)
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch(() => {
        if (!cancelled) setError(copy.leaderboards.loadFailed);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetcher, period, reloadKey]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  // `data` keeps the last board on screen while another period loads.
  return { data, loading, error, reload };
}

/** The "Show me on public leaderboards" switch on the Account page. */
export function useLeaderboardVisibility(fetcher: ApiFetcher) {
  const [visible, setVisible] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetcher<{ user: { showOnLeaderboards?: boolean } | null }>("/api/user")
      .then((body) => {
        if (!cancelled) setVisible(body.user?.showOnLeaderboards ?? true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [fetcher]);

  const update = useCallback(
    async (next: boolean) => {
      setError("");
      setSaving(true);
      const previous = visible;
      setVisible(next);
      try {
        const saved = await fetcher<UpdateUserResponse>("/api/user", {
          method: "PATCH",
          body: { showOnLeaderboards: next },
        });
        setVisible(saved.showOnLeaderboards);
      } catch {
        setVisible(previous);
        setError(copy.leaderboards.visibilityFailed);
      } finally {
        setSaving(false);
      }
    },
    [fetcher, visible]
  );

  return { visible, saving, error, update };
}
