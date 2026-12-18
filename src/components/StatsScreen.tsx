"use client";

// The Stats screen: focus time and habits over the last 7, 30 or 90 days.
//
// One range control above everything it scopes, then the headline numbers,
// then the charts. Each chart is one series in the accent colour on a hairline
// grid, reads out a value on hover or keyboard focus, and has a table view
// under it. All the arithmetic is in lib/stats.ts.

import { useEffect, useMemo, useState } from "react";
import {
  NO_TASK_LABEL, dayKey, dayMonth, focusStreak, formatMinutes, habitRates, hourLabel, lastDays,
  minutesByDay, minutesByStartHour, minutesByTask, sessionsBetween, shortDate, startOfDay, summarize,
  type FocusSession, type StatsHabit,
} from "@/lib/stats";

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];
const RANGE_KEY = "statsRange";
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/* ---------- column chart ---------- */

type Column = {
  key: string;
  value: number;
  /** Names the column in the readout and the table. */
  label: string;
  /** The axis label under it, or "" for none. */
  axis: string;
};

// Gridline steps, in minutes: the smallest that covers the tallest column in
// four lines or fewer.
const STEPS = [5, 10, 15, 20, 30, 60, 120, 180, 240, 360, 480, 600, 900, 1200];

function tickLabel(min: number): string {
  if (min === 0) return "0";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h}h${rest}` : `${h}h`;
}

function ColumnChart({ columns, avg, name }: { columns: Column[]; avg?: number; name: string }) {
  const [active, setActive] = useState<number | null>(null);
  const most = Math.max(0, ...columns.map((c) => c.value));
  const step = STEPS.find((s) => s * 4 >= most) ?? STEPS[STEPS.length - 1];
  const top = Math.max(step, Math.ceil(most / step) * step);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const pct = (v: number) => `${(v / top) * 100}%`;
  const best = columns.findIndex((c) => c.value === most && most > 0);
  const n = columns.length;

  const tip = active === null ? null : columns[active];
  const side = active === null ? "" : active < n * 0.15 ? " left" : active >= n * 0.85 ? " right" : "";

  return (
    <div className="st-chart">
      <div className="st-plot" onMouseLeave={() => setActive(null)}>
        <div className="st-grid" aria-hidden="true">
          {ticks.map((t) => (
            <div key={t} className="st-gridline" style={{ bottom: pct(t) }}>
              <span className="st-tick">{tickLabel(t)}</span>
            </div>
          ))}
        </div>
        {avg !== undefined && avg > 0 && (
          <div className="st-avg" style={{ bottom: pct(avg) }} aria-hidden="true">
            <span>avg</span>
          </div>
        )}
        <div className="st-cols" role="group" aria-label={name}>
          {columns.map((c, i) => (
            <button
              key={c.key}
              type="button"
              className={"st-col" + (active === i ? " active" : "")}
              aria-label={`${c.label}: ${formatMinutes(c.value)}`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            >
              {c.value > 0 && <i style={{ height: pct(c.value) }} />}
              {/* The best column carries its figure, unless its readout is open. */}
              {i === best && active !== i && (
                <span className="st-cap" style={{ bottom: pct(c.value) }} aria-hidden="true">
                  {formatMinutes(c.value)}
                </span>
              )}
            </button>
          ))}
        </div>
        {tip && active !== null && (
          <div
            className={"st-tip" + side}
            style={{ left: `${((active + 0.5) / n) * 100}%`, bottom: pct(tip.value) }}
            aria-hidden="true"
          >
            <b>{formatMinutes(tip.value)}</b>
            <span>{tip.label}</span>
          </div>
        )}
      </div>
      <div className={"st-axis" + (n > 14 ? " dense" : "")} aria-hidden="true">
        {columns.map((c) => (
          <span key={c.key}>{c.axis && <b>{c.axis}</b>}</span>
        ))}
      </div>
    </div>
  );
}

/* ---------- table view ---------- */

function TableView({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="st-table">
      <summary>Show as table</summary>
      <div className="st-table-scroll">
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((cell, j) => (
                  <td key={j} className={j > 0 ? "num" : undefined}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/* ---------- pieces ---------- */

function Kpi({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <div className="st-kpi">
      <div className="card-eyebrow">{label}</div>
      <div className="st-kpi-value">{value}</div>
      {children}
    </div>
  );
}

function Delta({ now, before, range }: { now: number; before: number; range: Range }) {
  const period = `the previous ${range} days`;
  if (now === 0 && before === 0) return <div className="st-delta">No focus in either period</div>;
  const diff = now - before;
  if (Math.abs(diff) < 1) return <div className="st-delta">Same as {period}</div>;
  return (
    <div className={"st-delta " + (diff > 0 ? "up" : "down")}>
      <span aria-hidden="true">{diff > 0 ? "▲ " : "▼ "}</span>
      {formatMinutes(Math.abs(diff))} {diff > 0 ? "more" : "less"} than {period}
    </div>
  );
}

function CardHead({ title, meta }: { title: string; meta?: React.ReactNode }) {
  return (
    <div className="card-head">
      <div className="card-heading">
        <div className="card-eyebrow">{title}</div>
      </div>
      {meta && <div className="card-meta">{meta}</div>}
    </div>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const percent = (part: number, whole: number) => `${whole ? Math.round((part / whole) * 100) : 0}%`;

/* ---------- screen ---------- */

export default function StatsScreen({
  sessions,
  habits,
  completed,
  now,
}: {
  /** Every focus session on record, or null while they load. */
  sessions: FocusSession[] | null;
  habits: StatsHabit[];
  completed: Set<string>;
  now: Date;
}) {
  const [range, setRange] = useState<Range>(30);

  // Read after mount, not during render, so the server's HTML (always 30 days)
  // matches the first client render.
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(RANGE_KEY));
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if ((RANGES as readonly number[]).includes(saved)) setRange(saved as Range);
    } catch {
      // Storage blocked: stay on the default.
    }
  }, []);

  function pickRange(r: Range) {
    setRange(r);
    try {
      localStorage.setItem(RANGE_KEY, String(r));
    } catch {
      // Not remembered, which is fine.
    }
  }

  // Keyed on the day so the per-second clock doesn't redo the sums.
  const today = dayKey(now);
  const stats = useMemo(() => {
    const all = sessions ?? [];
    const days = lastDays(now, range);
    const previous = lastDays(startOfDay(now, -range), range);
    const inRange = sessionsBetween(all, days[0], days[days.length - 1]);
    const byDay = minutesByDay(all);

    // Per day for 7 and 30 days; per week (Monday first) for 90.
    let columns: Column[];
    if (range === 90) {
      const weeks = new Map<string, Column>();
      for (const d of days) {
        const monday = startOfDay(d, -((d.getDay() + 6) % 7));
        const key = dayKey(monday);
        const col = weeks.get(key) ?? { key, value: 0, label: `Week of ${dayMonth(monday)}`, axis: "" };
        col.value += byDay.get(dayKey(d)) ?? 0;
        weeks.set(key, col);
      }
      columns = [...weeks.values()];
      columns.forEach((c, i) => {
        if ((columns.length - 1 - i) % 4 === 0) c.axis = dayMonth(new Date(c.key + "T00:00"));
      });
    } else {
      columns = days.map((d, i) => ({
        key: dayKey(d),
        value: byDay.get(dayKey(d)) ?? 0,
        label: shortDate(d),
        axis: range === 7 ? WEEKDAY_SHORT[d.getDay()] : (days.length - 1 - i) % 7 === 0 ? dayMonth(d) : "",
      }));
    }

    const hours = minutesByStartHour(inRange);
    return {
      summary: summarize(all, days),
      before: summarize(all, previous),
      streak: focusStreak(byDay, now),
      columns,
      tasks: minutesByTask(inRange),
      hours,
      busiest: hours.indexOf(Math.max(...hours)),
      habits: habitRates(habits, completed, days, now),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, habits, completed, range, today]);

  const { summary, before, streak, columns, tasks, hours, busiest } = stats;
  const hasFocus = summary.sessions > 0;
  const weekly = range === 90;
  const perColumnAvg = weekly ? summary.totalMin / columns.length : summary.dailyAvgMin;

  const TOP_TASKS = 6;
  const shown = tasks.length > TOP_TASKS + 1 ? tasks.slice(0, TOP_TASKS) : tasks;
  const rest = tasks.slice(shown.length);
  const taskRows = rest.length
    ? [
        ...shown,
        {
          task: plural(rest.length, "other"),
          minutes: rest.reduce((a, t) => a + t.minutes, 0),
          sessions: rest.reduce((a, t) => a + t.sessions, 0),
        },
      ]
    : shown;
  const topTask = Math.max(0, ...taskRows.map((t) => t.minutes));

  return (
    <div className="page wide">
      <div className="page-header">
        <div>
          <h1 className="page-title">Stats</h1>
          <p className="page-sub">Focus sessions and habits over the last {range} days.</p>
        </div>
        <div className="page-actions">
          <div className="seg" role="radiogroup" aria-label="Range">
            {RANGES.map((r) => (
              <button
                key={r}
                role="radio"
                aria-checked={range === r}
                className={"seg-btn" + (range === r ? " active" : "")}
                onClick={() => pickRange(r)}
              >
                {r} days
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={"st-body" + (sessions ? "" : " loading")} aria-busy={!sessions}>
        <div className="st-kpis">
          <Kpi label="Focus time" value={formatMinutes(summary.totalMin)}>
            <Delta now={summary.totalMin} before={before.totalMin} range={range} />
          </Kpi>
          <Kpi label="Sessions" value={String(summary.sessions)}>
            <div className="st-delta">
              {hasFocus ? `${formatMinutes(summary.avgSessionMin)} on average` : "None yet in this range"}
            </div>
          </Kpi>
          <Kpi label="Daily average" value={formatMinutes(summary.dailyAvgMin)}>
            <div className="st-delta">Focus on {summary.activeDays} of {range} days</div>
          </Kpi>
          <Kpi label="Focus streak" value={plural(streak.current, "day")}>
            <div className="st-delta">Best: {plural(streak.best, "day")}</div>
          </Kpi>
        </div>

        <section className="card st-wide">
          <CardHead
            title={weekly ? "Focus per week" : "Focus per day"}
            meta={hasFocus && <>Average <b>{formatMinutes(perColumnAvg)}</b> a {weekly ? "week" : "day"}</>}
          />
          {hasFocus ? (
            <>
              <ColumnChart columns={columns} avg={perColumnAvg} name={weekly ? "Focus per week" : "Focus per day"} />
              <TableView
                caption={weekly ? "Focus per week" : "Focus per day"}
                head={[weekly ? "Week" : "Day", "Focus"]}
                rows={columns.map((c) => [c.label, formatMinutes(c.value)])}
              />
            </>
          ) : (
            <p className="st-empty">No focus sessions in the last {range} days. Start one from the Focus screen.</p>
          )}
        </section>

        <section className="card">
          <CardHead title="By task" meta={hasFocus && plural(tasks.length, "task")} />
          {hasFocus ? (
            <>
              <ul className="st-bars">
                {taskRows.map((t) => (
                  <li key={t.task} className="st-bar-row">
                    <span className={"st-bar-name" + (t.task === NO_TASK_LABEL ? " muted" : "")} title={t.task}>
                      {t.task}
                    </span>
                    <span className="st-bar-track" aria-hidden="true">
                      <i style={{ width: `${(t.minutes / topTask) * 100}%` }} />
                    </span>
                    <span className="st-bar-value">
                      {formatMinutes(t.minutes)}
                      <small>{percent(t.minutes, summary.totalMin)}</small>
                    </span>
                  </li>
                ))}
              </ul>
              <TableView
                caption="Focus by task"
                head={["Task", "Focus", "Sessions", "Share"]}
                rows={tasks.map((t) => [t.task, formatMinutes(t.minutes), t.sessions, percent(t.minutes, summary.totalMin)])}
              />
            </>
          ) : (
            <p className="st-empty">Pick a task when you start a session to see where your time goes.</p>
          )}
        </section>

        <section className="card">
          <CardHead title="Time of day" meta={hasFocus && <>Busiest <b>{hourLabel(busiest)}</b></>} />
          {hasFocus ? (
            <>
              <ColumnChart
                name="Focus by time of day"
                columns={hours.map((v, h) => ({
                  key: String(h),
                  value: v,
                  label: `${hourLabel(h)} to ${hourLabel((h + 1) % 24)}`,
                  axis: h % 6 === 0 ? hourLabel(h) : "",
                }))}
              />
              <TableView
                caption="Focus by the hour sessions started"
                head={["Hour", "Focus"]}
                rows={hours.map((v, h) => [hourLabel(h), formatMinutes(v)])}
              />
            </>
          ) : (
            <p className="st-empty">Your busiest hours will show here once you have sessions.</p>
          )}
        </section>

        <section className="card st-wide">
          <CardHead title="Habits" meta="Days kept when due" />
          {stats.habits.length > 0 ? (
            <>
              <ul className="st-meters">
                {stats.habits.map((h) => (
                  <li key={h.id} className="st-meter">
                    <span className="st-bar-name" title={h.name}>{h.name}</span>
                    <span className="st-bar-track" aria-hidden="true">
                      <i style={{ width: `${(h.rate ?? 0) * 100}%` }} />
                    </span>
                    <span className="st-bar-value">
                      {h.rate === null ? "–" : percent(h.done, h.scheduled)}
                      <small>{h.rate === null ? "not due" : `${h.done} of ${h.scheduled}`}</small>
                    </span>
                    <span className="st-meter-streak">{h.streak > 0 ? `${h.streak} in a row` : ""}</span>
                  </li>
                ))}
              </ul>
              <TableView
                caption="Habits kept when due"
                head={["Habit", "Kept", "Due", "Rate", "In a row"]}
                rows={stats.habits.map((h) => [
                  h.name, h.done, h.scheduled, h.rate === null ? "–" : percent(h.done, h.scheduled), h.streak,
                ])}
              />
            </>
          ) : (
            <p className="st-empty">No habits yet. Add one from the Habits screen.</p>
          )}
        </section>
      </div>
    </div>
  );
}
