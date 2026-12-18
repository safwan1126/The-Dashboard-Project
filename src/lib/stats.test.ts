import { describe, expect, it } from "vitest";
import {
  dailyInsight,
  dayKey,
  focusStreak,
  formatMinutes,
  habitRates,
  hourLabel,
  lastDays,
  minutesByDay,
  minutesByStartHour,
  minutesByTask,
  summarize,
  type FocusSession,
  type Insight,
  type StatsHabit,
} from "./stats";

// Tuesday 17 November 2026, mid-afternoon, local time.
const NOW = new Date(2026, 10, 17, 14, 0);

/** A session finishing `daysAgo` days before NOW, at `hour`:00, lasting `min` minutes. */
function session(daysAgo: number, hour: number, min: number, task: string | null = null): FocusSession {
  const end = new Date(2026, 10, 17 - daysAgo, hour, 0);
  return { task, completedAt: end.getTime(), duration: min * 60 };
}

/** An insight flattened to plain sentences, for readable assertions. */
function text(i: Insight) {
  const flat = (parts: Insight["lead"]) => parts.map((p) => (typeof p === "string" ? p : p.strong)).join("");
  return { lead: flat(i.lead), notes: i.notes.map(flat) };
}

describe("formatMinutes", () => {
  it("reads naturally at every size", () => {
    expect(formatMinutes(0)).toBe("0 min");
    expect(formatMinutes(25)).toBe("25 min");
    expect(formatMinutes(59.6)).toBe("1h");
    expect(formatMinutes(85)).toBe("1h 25m");
    expect(formatMinutes(120)).toBe("2h");
  });
});

describe("hourLabel", () => {
  it("names midnight and noon as people do", () => {
    expect([0, 9, 12, 13, 23].map(hourLabel)).toEqual(["12am", "9am", "12pm", "1pm", "11pm"]);
  });
});

describe("summarize", () => {
  it("totals a span and spreads the daily average over every day in it", () => {
    const sessions = [session(0, 10, 25), session(1, 9, 50), session(1, 15, 25), session(9, 9, 60)];
    const s = summarize(sessions, lastDays(NOW, 7));

    expect(s.totalMin).toBe(100);
    expect(s.sessions).toBe(3);
    expect(s.avgSessionMin).toBeCloseTo(33.33, 1);
    expect(s.activeDays).toBe(2);
    expect(s.dailyAvgMin).toBeCloseTo(100 / 7, 5);
  });

  it("is all zeros for a quiet span", () => {
    expect(summarize([], lastDays(NOW, 7))).toEqual({
      totalMin: 0, sessions: 0, avgSessionMin: 0, activeDays: 0, dailyAvgMin: 0,
    });
  });
});

describe("focusStreak", () => {
  it("counts back from today", () => {
    const byDay = minutesByDay([session(0, 9, 25), session(1, 9, 25), session(2, 9, 25), session(5, 9, 25)]);
    expect(focusStreak(byDay, NOW)).toEqual({ current: 3, best: 3 });
  });

  it("does not count a streak as broken before today is over", () => {
    const byDay = minutesByDay([session(1, 9, 25), session(2, 9, 25)]);
    expect(focusStreak(byDay, NOW).current).toBe(2);
  });

  it("is broken once a whole day passes without focus", () => {
    const byDay = minutesByDay([session(2, 9, 25), session(3, 9, 25)]);
    expect(focusStreak(byDay, NOW).current).toBe(0);
  });

  it("remembers the longest run on record, across a month boundary", () => {
    // 28 Oct to 2 Nov is six days running.
    const run = [20, 19, 18, 17, 16, 15].map((d) => session(d, 9, 25));
    const byDay = minutesByDay([...run, session(0, 9, 25)]);
    expect(focusStreak(byDay, NOW)).toEqual({ current: 1, best: 6 });
  });
});

describe("minutesByTask", () => {
  it("ranks tasks by time and groups untitled sessions", () => {
    const rows = minutesByTask([
      session(0, 9, 25, "Reading"), session(0, 10, 50, "Spec"), session(0, 11, 25, "Reading"), session(0, 12, 15),
    ]);
    expect(rows).toEqual([
      { task: "Reading", minutes: 50, sessions: 2 },
      { task: "Spec", minutes: 50, sessions: 1 },
      { task: "No task", minutes: 15, sessions: 1 },
    ]);
  });
});

describe("minutesByStartHour", () => {
  it("files each session under the hour it started, not the hour it ended", () => {
    // Ends 10:00 after 50 minutes, so it started at 9:10.
    const hours = minutesByStartHour([session(0, 10, 50), session(0, 15, 25)]);
    expect(hours[9]).toBe(50);
    expect(hours[10]).toBe(0);
    expect(hours[14]).toBe(25);
    expect(hours.reduce((a, b) => a + b, 0)).toBe(75);
  });
});

describe("habitRates", () => {
  const days = lastDays(NOW, 7); // Wed 11 to Tue 17 Nov
  const daily: StatsHabit = { id: "run", name: "Run", frequency: [0, 1, 2, 3, 4, 5, 6], createdAt: "2026-01-01" };

  it("counts only the days a habit was due", () => {
    const weekdays: StatsHabit = { id: "read", name: "Read", frequency: [1, 2, 3, 4, 5], createdAt: "2026-01-01" };
    const done = new Set(["read|2026-11-11", "read|2026-11-12", "read|2026-11-15"]);
    // Due Wed 11, Thu 12, Fri 13 and Mon 16. Sun 15 is not a due day, and today
    // (Tue 17) is not done yet.
    const [r] = habitRates([weekdays], done, days, NOW);
    expect(r).toMatchObject({ scheduled: 4, done: 2, rate: 0.5 });
  });

  it("does not hold today against a habit until it is done", () => {
    const done = new Set(["run|2026-11-16"]);
    expect(habitRates([daily], done, days, NOW)[0].scheduled).toBe(6);
    done.add("run|2026-11-17");
    expect(habitRates([daily], done, days, NOW)[0]).toMatchObject({ scheduled: 7, done: 2 });
  });

  it("ignores the days before a habit existed", () => {
    const fresh: StatsHabit = { ...daily, createdAt: "2026-11-15" };
    expect(habitRates([fresh], new Set(), days, NOW)[0].scheduled).toBe(2);
  });

  it("reports no rate, rather than 0%, when nothing was due", () => {
    const never: StatsHabit = { ...daily, frequency: [] };
    expect(habitRates([never], new Set(), days, NOW)[0].rate).toBeNull();
  });

  it("reports the current streak", () => {
    const done = new Set(["run|2026-11-14", "run|2026-11-15", "run|2026-11-16"]);
    expect(habitRates([daily], done, days, NOW)[0].streak).toBe(3);
  });
});

describe("dailyInsight", () => {
  const none = new Set<string>();

  it("names the one task yesterday's focus went to", () => {
    const sessions = [session(1, 21, 25, "Book reading"), session(3, 9, 25, "Spec"), session(4, 9, 25, "Spec")];
    expect(text(dailyInsight(sessions, [], none, NOW)).lead).toBe("Yesterday you spent 25 min on Book reading.");
  });

  it("leads with the total and the main task when yesterday was split", () => {
    const sessions = [
      session(1, 9, 50, "Book reading"), session(1, 14, 25, "Spec"), session(1, 16, 10),
      session(3, 9, 30),
    ];
    expect(text(dailyInsight(sessions, [], none, NOW)).lead).toBe(
      "Yesterday you focused for 1h 25m, most of it on Book reading (50 min)."
    );
  });

  it("gives just the total when no session had a task", () => {
    expect(text(dailyInsight([session(1, 9, 25), session(3, 9, 25)], [], none, NOW)).lead).toBe(
      "Yesterday you focused for 25 min."
    );
  });

  it("compares yesterday with the daily average of the week before", () => {
    // 7 x 20 min in the week before: an average of 20 min. Yesterday: 50.
    const week = [2, 3, 4, 5, 6, 7, 8].map((d) => session(d, 9, 20));
    const notes = text(dailyInsight([session(1, 9, 50, "Spec"), ...week, session(20, 9, 120)], [], none, NOW)).notes;
    expect(notes[0]).toBe("30 min more than your daily average for the week before.");

    const lighter = text(dailyInsight([session(1, 9, 10, "Spec"), ...week], [], none, NOW)).notes;
    expect(lighter[0]).toBe("10 min less than your daily average for the week before.");

    // A bigger day earlier in the month keeps 22 min from counting as a record.
    const level = text(dailyInsight([session(1, 9, 22, "Spec"), ...week, session(20, 9, 120)], [], none, NOW)).notes;
    expect(level[0]).toBe("Right on your daily average for the week before.");
  });

  it("calls out a record day", () => {
    const sessions = [session(1, 9, 90, "Spec"), session(3, 9, 60), session(12, 9, 75)];
    expect(text(dailyInsight(sessions, [], none, NOW)).notes[0]).toBe("Your most focused day in a month.");
  });

  it("welcomes a return after a quiet week", () => {
    const sessions = [session(1, 9, 25, "Spec"), session(15, 9, 25)];
    expect(text(dailyInsight(sessions, [], none, NOW)).notes[0]).toBe("Your first focus in over a week.");
  });

  it("points back to the last session when yesterday was quiet", () => {
    // Sunday 15 Nov, two days ago.
    const sessions = [session(2, 10, 40, "Write spec"), session(2, 12, 10)];
    expect(text(dailyInsight(sessions, [], none, NOW))).toEqual({
      lead: "No focus sessions yesterday.",
      notes: ["Your last was on Sunday: 50 min, mostly on Write spec."],
    });
  });

  it("uses a date instead of a weekday once the last session is over a week old", () => {
    const sessions = [session(10, 10, 25)];
    expect(text(dailyInsight(sessions, [], none, NOW)).notes[0]).toBe("Your last was on 7 Nov: 25 min.");
  });

  it("explains itself before there is any focus history", () => {
    expect(text(dailyInsight([], [], none, NOW))).toEqual({
      lead: "Finish a focus session and tomorrow this will tell you how the day went.",
      notes: [],
    });
  });

  it("adds how many of yesterday's habits were kept", () => {
    const habits: StatsHabit[] = [
      { id: "a", name: "Run", frequency: [0, 1, 2, 3, 4, 5, 6], createdAt: "2026-01-01" },
      { id: "b", name: "Read", frequency: [1], createdAt: "2026-01-01" },
      { id: "c", name: "Stretch", frequency: [1], createdAt: "2026-01-01" },
      // Not due on a Monday, and too new: neither counts.
      { id: "d", name: "Call", frequency: [3], createdAt: "2026-01-01" },
      { id: "e", name: "New", frequency: [1], createdAt: "2026-11-17" },
    ];
    const some = new Set(["a|2026-11-16", "b|2026-11-16"]);
    expect(text(dailyInsight([], habits, some, NOW)).notes).toContain("You kept 2 of 3 habits.");

    const all = new Set(["a|2026-11-16", "b|2026-11-16", "c|2026-11-16"]);
    expect(text(dailyInsight([], habits, all, NOW)).notes).toContain("You kept all 3 habits.");
  });

  it("keeps to two notes at most", () => {
    const habits: StatsHabit[] = [{ id: "a", name: "Run", frequency: [1], createdAt: "2026-01-01" }];
    const i = dailyInsight([session(1, 9, 25, "Spec"), session(3, 9, 25)], habits, new Set(), NOW);
    expect(i.notes.length).toBeLessThanOrEqual(2);
  });

  it("files a late-night session under the day it finished", () => {
    // Ends at 23:59 on Monday: yesterday.
    const lateNight = { task: "Spec", completedAt: new Date(2026, 10, 16, 23, 59).getTime(), duration: 1500 };
    expect(text(dailyInsight([lateNight], [], none, NOW)).lead).toBe("Yesterday you spent 25 min on Spec.");
    expect(dayKey(new Date(lateNight.completedAt))).toBe("2026-11-16");
  });
});
