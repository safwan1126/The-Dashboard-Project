// Pure arithmetic behind the Stats screen and Home's "Yesterday" card.
//
// Everything here works on data the dashboard already loads (every focus
// session, and the habit completions of the last 90 days), so nothing new is
// stored. A session counts towards the day it *finished*, matching the
// activity heatmap.

import { computeStreak } from "./habitStreak";

export type FocusSession = {
  task: string | null;
  completedAt: number;
  /** Seconds. */
  duration: number;
};

export type StatsHabit = { id: string; name: string; frequency: number[]; createdAt: string };

/* ---------- dates ---------- */

const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** YYYY-MM-DD in local time, the key habit completions use. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of `d`, moved by `offset` days. */
export function startOfDay(d: Date, offset = 0): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
}

/** The `n` days ending with `end`'s day, oldest first. */
export function lastDays(end: Date, n: number): Date[] {
  return Array.from({ length: n }, (_, i) => startOfDay(end, i - (n - 1)));
}

/** "Tue 17 Nov" */
export function shortDate(d: Date): string {
  return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** "17 Nov" */
export function dayMonth(d: Date): string {
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/* ---------- formatting ---------- */

/** "25 min", "1h", "1h 25m". */
export function formatMinutes(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}

/** "12am", "9am", "12pm", "1pm". */
export function hourLabel(h: number): string {
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve}${h < 12 ? "am" : "pm"}`;
}

/* ---------- focus ---------- */

/** Minutes of focus per day, keyed by `dayKey`. */
export function minutesByDay(sessions: FocusSession[]): Map<string, number> {
  const byDay = new Map<string, number>();
  for (const s of sessions) {
    const key = dayKey(new Date(s.completedAt));
    byDay.set(key, (byDay.get(key) ?? 0) + s.duration / 60);
  }
  return byDay;
}

/** The sessions that finished on any day from `first` to `last`, inclusive. */
export function sessionsBetween(sessions: FocusSession[], first: Date, last: Date): FocusSession[] {
  const from = startOfDay(first).getTime();
  const to = startOfDay(last, 1).getTime();
  return sessions.filter((s) => s.completedAt >= from && s.completedAt < to);
}

export type Summary = {
  totalMin: number;
  sessions: number;
  avgSessionMin: number;
  /** Days in the span with any focus. */
  activeDays: number;
  /** Spread over every day in the span, quiet ones included. */
  dailyAvgMin: number;
};

export function summarize(sessions: FocusSession[], days: Date[]): Summary {
  if (days.length === 0) return { totalMin: 0, sessions: 0, avgSessionMin: 0, activeDays: 0, dailyAvgMin: 0 };
  const inSpan = sessionsBetween(sessions, days[0], days[days.length - 1]);
  const totalMin = inSpan.reduce((sum, s) => sum + s.duration / 60, 0);
  const activeDays = new Set(inSpan.map((s) => dayKey(new Date(s.completedAt)))).size;
  return {
    totalMin,
    sessions: inSpan.length,
    avgSessionMin: inSpan.length ? totalMin / inSpan.length : 0,
    activeDays,
    dailyAvgMin: totalMin / days.length,
  };
}

/**
 * Days running with some focus. The current run ends today, or yesterday while
 * today has none yet: a streak isn't broken before the day is over.
 */
export function focusStreak(byDay: Map<string, number>, today: Date): { current: number; best: number } {
  const active = (d: Date) => (byDay.get(dayKey(d)) ?? 0) > 0;

  let current = 0;
  let cursor = active(today) ? startOfDay(today) : startOfDay(today, -1);
  while (active(cursor)) {
    current++;
    cursor = startOfDay(cursor, -1);
  }

  let best = current;
  for (const [key, min] of byDay) {
    if (min <= 0) continue;
    const [y, m, d] = key.split("-").map(Number);
    const day = new Date(y, m - 1, d);
    if (active(startOfDay(day, -1))) continue; // not the start of a run
    let run = 0;
    for (let c = day; active(c); c = startOfDay(c, 1)) run++;
    best = Math.max(best, run);
  }
  return { current, best };
}

export const NO_TASK_LABEL = "No task";

export type TaskMinutes = { task: string; minutes: number; sessions: number };

/** Time per task, most first. Sessions without a task are grouped together. */
export function minutesByTask(sessions: FocusSession[]): TaskMinutes[] {
  const byTask = new Map<string, TaskMinutes>();
  for (const s of sessions) {
    const task = s.task?.trim() || NO_TASK_LABEL;
    const row = byTask.get(task) ?? { task, minutes: 0, sessions: 0 };
    row.minutes += s.duration / 60;
    row.sessions++;
    byTask.set(task, row);
  }
  return [...byTask.values()].sort((a, b) => b.minutes - a.minutes);
}

/** Minutes of focus by the hour each session started, 0 to 23. */
export function minutesByStartHour(sessions: FocusSession[]): number[] {
  const hours = Array<number>(24).fill(0);
  for (const s of sessions) {
    const start = new Date(s.completedAt - s.duration * 1000);
    hours[start.getHours()] += s.duration / 60;
  }
  return hours;
}

/* ---------- habits ---------- */

export type HabitRate = {
  id: string;
  name: string;
  /** Days the habit was due in the span (today only once it is done). */
  scheduled: number;
  done: number;
  /** done / scheduled, or null when nothing was due. */
  rate: number | null;
  streak: number;
};

export function habitRates(habits: StatsHabit[], completed: Set<string>, days: Date[], today: Date): HabitRate[] {
  const todayKey = dayKey(today);
  return habits.map((h) => {
    const created = h.createdAt.slice(0, 10);
    let scheduled = 0;
    let done = 0;
    for (const d of days) {
      const key = dayKey(d);
      if (key < created || !h.frequency.includes(d.getDay())) continue;
      const kept = completed.has(`${h.id}|${key}`);
      // An unfinished today is not a miss yet.
      if (key === todayKey && !kept) continue;
      scheduled++;
      if (kept) done++;
    }
    const dates = new Set<string>();
    for (const k of completed) {
      const [id, date] = k.split("|");
      if (id === h.id) dates.add(date);
    }
    return {
      id: h.id,
      name: h.name,
      scheduled,
      done,
      rate: scheduled ? done / scheduled : null,
      streak: computeStreak(h.frequency, dates, today),
    };
  });
}

/* ---------- the daily insight ---------- */

/** Plain text, or a figure or name to pick out. */
export type InsightPart = string | { strong: string };
export type Insight = { lead: InsightPart[]; notes: InsightPart[][] };

const total = (sessions: FocusSession[]) => sessions.reduce((sum, s) => sum + s.duration / 60, 0);

/** The task most of these sessions went to, if any of them had one. */
function mainTask(sessions: FocusSession[]): TaskMinutes | null {
  return minutesByTask(sessions).find((t) => t.task !== NO_TASK_LABEL) ?? null;
}

/** A sentence or two about yesterday, for the Home card. */
export function dailyInsight(
  sessions: FocusSession[],
  habits: StatsHabit[],
  completed: Set<string>,
  now: Date
): Insight {
  const today = startOfDay(now);
  const yesterday = startOfDay(now, -1);
  const notes: InsightPart[][] = [];
  let lead: InsightPart[];

  const ySessions = sessionsBetween(sessions, yesterday, yesterday);
  const before = sessions.filter((s) => s.completedAt < yesterday.getTime());

  if (ySessions.length > 0) {
    const yMin = total(ySessions);
    const tasks = minutesByTask(ySessions);
    const top = mainTask(ySessions);

    if (!top) {
      lead = ["Yesterday you focused for ", { strong: formatMinutes(yMin) }, "."];
    } else if (tasks.length === 1) {
      lead = ["Yesterday you spent ", { strong: formatMinutes(yMin) }, " on ", { strong: top.task }, "."];
    } else {
      lead = [
        "Yesterday you focused for ", { strong: formatMinutes(yMin) },
        ", most of it on ", { strong: top.task }, ` (${formatMinutes(top.minutes)}).`,
      ];
    }

    // Compared with the week before, or with the month for a standout day.
    const byDay = minutesByDay(sessions);
    const week = lastDays(startOfDay(yesterday, -1), 7).map((d) => byDay.get(dayKey(d)) ?? 0);
    const weekTotal = week.reduce((a, b) => a + b, 0);
    const bestBefore = Math.max(0, ...lastDays(startOfDay(yesterday, -1), 29).map((d) => byDay.get(dayKey(d)) ?? 0));

    if (weekTotal === 0) {
      notes.push(["Your first focus in over a week."]);
    } else if (yMin > bestBefore) {
      notes.push(["Your most focused day in a month."]);
    } else {
      const diff = yMin - weekTotal / 7;
      if (Math.abs(diff) < 5) {
        notes.push(["Right on your daily average for the week before."]);
      } else {
        notes.push([
          { strong: formatMinutes(Math.abs(diff)) },
          ` ${diff > 0 ? "more" : "less"} than your daily average for the week before.`,
        ]);
      }
    }
  } else if (sessions.length > 0) {
    lead = ["No focus sessions yesterday."];
    if (before.length > 0) {
      const last = new Date(Math.max(...before.map((s) => s.completedAt)));
      const lastDay = sessionsBetween(before, last, last);
      const daysAgo = Math.round((today.getTime() - startOfDay(last).getTime()) / 86_400_000);
      const when = daysAgo < 7 ? WEEKDAYS[last.getDay()] : dayMonth(last);
      const top = mainTask(lastDay);
      notes.push(
        top
          ? [`Your last was on ${when}: `, { strong: formatMinutes(total(lastDay)) }, ", mostly on ", { strong: top.task }, "."]
          : [`Your last was on ${when}: `, { strong: formatMinutes(total(lastDay)) }, "."]
      );
    }
  } else {
    lead = ["Finish a focus session and tomorrow this will tell you how the day went."];
  }

  // Yesterday's habits: those due that day and already created by then.
  const yKey = dayKey(yesterday);
  const due = habits.filter((h) => h.frequency.includes(yesterday.getDay()) && h.createdAt.slice(0, 10) <= yKey);
  if (due.length > 0) {
    const kept = due.filter((h) => completed.has(`${h.id}|${yKey}`)).length;
    const n = due.length;
    if (n === 1) notes.push([kept ? "You kept your habit." : "Your habit was missed."]);
    else if (kept === n) notes.push(["You kept ", { strong: `all ${n}` }, " habits."]);
    else if (kept === 0) notes.push([`None of your ${n} habits were kept.`]);
    else notes.push(["You kept ", { strong: `${kept} of ${n}` }, " habits."]);
  }

  return { lead, notes: notes.slice(0, 2) };
}
