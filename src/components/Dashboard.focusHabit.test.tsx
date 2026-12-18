// Finishing a focus session on a habit ticks the habit off for today, and the
// focus timer's task picker offers today's habits alongside To Do tasks.

import { StrictMode } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("screen=pomodoro"),
}));

vi.mock("@/lib/microsoft/syncTasks", () => ({
  syncTasksToMicrosoft: vi.fn(async () => ({ success: true })),
  deleteTaskFromMicrosoft: vi.fn(async () => undefined),
}));
vi.mock("@/lib/data/habits", () => ({
  addHabit: vi.fn(async () => undefined),
  deleteHabit: vi.fn(async () => undefined),
  updateHabitFrequency: vi.fn(async () => undefined),
  toggleHabitToday: vi.fn(async () => 0),
}));
vi.mock("@/lib/data/taskPins", () => ({
  setTaskPin: vi.fn(async () => ({ success: true })),
  importTaskPins: vi.fn(async () => ({ success: true })),
}));
vi.mock("@/lib/data/pomoSessions", () => ({
  addPomoSession: vi.fn(async () => undefined),
}));
vi.mock("@/lib/data/notes", () => ({
  addNote: vi.fn(async () => undefined),
  updateNoteBody: vi.fn(async () => undefined),
  deleteNote: vi.fn(async () => undefined),
  addNoteImages: vi.fn(async () => undefined),
  removeNoteImage: vi.fn(async () => undefined),
}));
vi.mock("@/app/auth/actions", () => ({
  signOut: vi.fn(async () => undefined),
}));
vi.mock("@/lib/settings/actions", () => ({
  updateProfileName: vi.fn(async () => undefined),
  changePassword: vi.fn(async () => undefined),
  disconnectMicrosoft: vi.fn(async () => undefined),
  disconnectGoogle: vi.fn(async () => undefined),
}));

import Dashboard from "./Dashboard";
import { parsePomoState } from "@/lib/pomodoro";
import { toggleHabitToday } from "@/lib/data/habits";
import { addPomoSession } from "@/lib/data/pomoSessions";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const HABITS = [
  { id: "read", name: "Book reading", strk: 4, done: false, frequency: EVERY_DAY, createdAt: "2026-01-01" },
  { id: "run", name: "Morning run", strk: 2, done: true, frequency: EVERY_DAY, createdAt: "2026-01-01" },
  { id: "never", name: "Never due", strk: 0, done: false, frequency: [], createdAt: "2026-01-01" },
];
let remoteTasks: { id: string; name: string; done: boolean; pinned: boolean }[] = [];

const toggleMock = toggleHabitToday as unknown as ReturnType<typeof vi.fn>;
const sessionMock = addPomoSession as unknown as ReturnType<typeof vi.fn>;

function renderDashboard() {
  return render(
    <StrictMode>
      <Dashboard
        email="test@example.com"
        name="Test"
        microsoftConnected
        googleConnected={false}
        initialHabits={HABITS}
        initialHabitCompletions={[]}
        initialNotes={[]}
        // A minute into a focus session, so it can be finished straight away.
        initialPomo={{ ...parsePomoState(undefined), remain: 60 }}
      />
    </StrictMode>
  );
}

async function focusOn(name: string) {
  const user = userEvent.setup();
  renderDashboard();
  await user.click(await screen.findByRole("button", { name: /select a task/i }));
  const picker = screen.getByText("Focus on a task").parentElement!;
  await user.click(await within(picker).findByRole("button", { name: new RegExp(name, "i") }));
  await user.click(screen.getByRole("button", { name: "Skip to end" }));
}

beforeEach(() => {
  remoteTasks = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const body = String(input).startsWith("/api/tasks") ? JSON.stringify(remoteTasks) : "[]";
    return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

describe("habits in the focus timer", () => {
  it("offers only the habits still to do today", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await user.click(await screen.findByRole("button", { name: /select a task/i }));
    const picker = screen.getByText("Focus on a task").parentElement!;

    expect(within(picker).getByRole("button", { name: /book reading/i })).toHaveTextContent("Habit");
    expect(within(picker).queryByText("Morning run")).not.toBeInTheDocument();
    expect(within(picker).queryByText("Never due")).not.toBeInTheDocument();
  });

  it("ticks the habit off when a session on it finishes", async () => {
    await focusOn("Book reading");

    await waitFor(() => expect(toggleMock).toHaveBeenCalledWith("read", false));
    expect(toggleMock).toHaveBeenCalledTimes(1);
    expect(sessionMock).toHaveBeenCalledWith("Book reading", expect.any(Number), expect.any(Number));
  });

  it("counts a To Do task of the same name, whatever its case", async () => {
    remoteTasks = [{ id: "ms-1", name: "book reading", done: false, pinned: false }];
    await focusOn("book reading");

    await waitFor(() => expect(toggleMock).toHaveBeenCalledWith("read", false));
  });

  it("leaves habits alone for any other task", async () => {
    remoteTasks = [{ id: "ms-1", name: "Write report", done: false, pinned: false }];
    await focusOn("Write report");

    await waitFor(() => expect(sessionMock).toHaveBeenCalled());
    expect(toggleMock).not.toHaveBeenCalled();
  });
});
