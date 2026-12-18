// Tasks typed on Home before the first load from Microsoft To Do has come back
// must survive that load, rather than be replaced by it.

import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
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
import { syncTasksToMicrosoft } from "@/lib/microsoft/syncTasks";

const syncMock = syncTasksToMicrosoft as unknown as ReturnType<typeof vi.fn>;
let releaseTasks: () => void = () => {};

beforeEach(() => {
  // /api/tasks answers only when the test says so.
  const tasksReady = new Promise<void>((resolve) => { releaseTasks = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("/api/tasks")) {
      await tasksReady;
      return new Response(JSON.stringify([{ id: "ms-1", name: "Existing task", done: false, pinned: true }]), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
});

describe("a saved Microsoft sign-in that no longer works", () => {
  it("asks to reconnect instead of showing an empty list", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/tasks")) {
        return new Response(JSON.stringify({ error: "microsoft_reauth" }), {
          status: 401, headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <Dashboard
        email="test@example.com"
        name="Test"
        microsoftConnected
        googleConnected={false}
        initialHabits={[]}
        initialHabitCompletions={[]}
        initialNotes={[]}
        initialPomo={parsePomoState(undefined)}
      />
    );

    const link = await screen.findByRole("link", { name: /reconnect microsoft to do/i });
    expect(link).toHaveAttribute("href", "/auth/microsoft");
    expect(screen.queryByRole("button", { name: /add task/i })).not.toBeInTheDocument();
  });
});

describe("adding tasks on Home", () => {
  it("keeps tasks typed before the first load arrives", async () => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Dashboard
          email="test@example.com"
          name="Test"
          microsoftConnected
          googleConnected={false}
          initialHabits={[]}
          initialHabitCompletions={[]}
          initialNotes={[]}
          initialPomo={parsePomoState(undefined)}
        />
      </StrictMode>
    );

    await user.click(screen.getByRole("button", { name: /add task/i }));
    await user.type(screen.getByLabelText("New task"), "Buy stamps{Enter}");
    expect(await screen.findByText("Buy stamps")).toBeInTheDocument();

    await act(async () => { releaseTasks(); });

    expect(await screen.findByText("Existing task")).toBeInTheDocument();
    expect(screen.getByText("Buy stamps")).toBeInTheDocument();
  });

  // Each sync outlasts the typing of the next task, so without the queue they
  // would overlap.
  it("never runs two syncs at once", async () => {
    let inFlight = 0;
    let most = 0;
    syncMock.mockImplementation(async () => {
      most = Math.max(most, ++inFlight);
      await new Promise((r) => setTimeout(r, 400));
      inFlight--;
      return { success: true };
    });
    const user = userEvent.setup();
    render(
      <Dashboard
        email="test@example.com"
        name="Test"
        microsoftConnected
        googleConnected={false}
        initialHabits={[]}
        initialHabitCompletions={[]}
        initialNotes={[]}
        initialPomo={parsePomoState(undefined)}
      />
    );
    await act(async () => { releaseTasks(); });
    await screen.findByText("Existing task");

    for (const name of ["One", "Two", "Three"]) {
      await user.click(screen.getByRole("button", { name: /add task/i }));
      await user.type(screen.getByLabelText("New task"), name + "{Enter}");
    }

    await vi.waitFor(() => {
      const last = syncMock.mock.calls.at(-1)?.[0] as { name: string }[];
      expect(last.map((t) => t.name)).toEqual(["Existing task", "One", "Two", "Three"]);
    }, { timeout: 5000 });
    // One after another, each sync takes the full 400ms.
    await vi.waitFor(() => expect(inFlight).toBe(0), { timeout: 5000 });
    expect(most).toBe(1);
  });
});
