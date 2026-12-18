"use client";

// The Home card that sums up yesterday: where the focus went, how it compares
// with the week before, and how many habits were kept. Built from the same
// numbers as the Stats screen, which it links to.

import { useMemo } from "react";
import {
  dailyInsight, dayKey, shortDate, startOfDay,
  type FocusSession, type InsightPart, type StatsHabit,
} from "@/lib/stats";

function Parts({ parts }: { parts: InsightPart[] }) {
  return (
    <>
      {parts.map((p, i) => (typeof p === "string" ? <span key={i}>{p}</span> : <strong key={i}>{p.strong}</strong>))}
    </>
  );
}

export default function DailyInsight({
  sessions,
  habits,
  completed,
  now,
  onOpenStats,
  className = "",
}: {
  /** Every focus session on record, or null while they load. */
  sessions: FocusSession[] | null;
  habits: StatsHabit[];
  completed: Set<string>;
  now: Date | null;
  onOpenStats: () => void;
  className?: string;
}) {
  // Keyed on the day so the per-second clock doesn't rebuild the sentence.
  const today = now ? dayKey(now) : null;
  const insight = useMemo(
    () => (sessions && now ? dailyInsight(sessions, habits, completed, now) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessions, habits, completed, today]
  );

  return (
    <div className={"card insight " + className}>
      <div className="card-head">
        <div className="card-heading">
          <div className="card-eyebrow">Yesterday</div>
        </div>
        {now && <div className="card-meta">{shortDate(startOfDay(now, -1))}</div>}
      </div>
      {insight ? (
        <>
          <p className="insight-lead"><Parts parts={insight.lead} /></p>
          {insight.notes.length > 0 && (
            <ul className="insight-notes">
              {insight.notes.map((n, i) => <li key={i}><Parts parts={n} /></li>)}
            </ul>
          )}
        </>
      ) : (
        <p className="insight-lead insight-pending">Looking back at yesterday…</p>
      )}
      <button className="insight-link" onClick={onOpenStats}>
        See all stats <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}
