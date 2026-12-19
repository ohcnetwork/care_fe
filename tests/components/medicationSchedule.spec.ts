import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

/**
 * How saved orders read on the MAR and when re-prescribed, old and new: a
 * range of days is how long a step lasts, steps without a sequence run
 * together, and a dose range larger at its start is an old taper.
 */

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

// Dates below are in India time (UTC+5:30), whatever the machine's zone.
test.use({ timezoneId: "Asia/Kolkata" });
test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/medication-schedule"),
    base: "/__medication-schedule-test/",
    plugins: [react()],
    resolve: {
      alias: {
        "@": path.resolve("src"),
        "@careConfig": path.resolve("care.config.ts"),
      },
    },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`/__medication-schedule-test/${file.fileName}`, {
        body: file.type === "chunk" ? file.code : Buffer.from(file.source),
        contentType: file.fileName.endsWith(".html")
          ? "text/html"
          : file.fileName.endsWith(".css")
            ? "text/css"
            : "application/javascript",
      });
    }
  }
});

test.beforeEach(async ({ page }) => {
  await page.route("**/__medication-schedule-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
  await page.goto("/__medication-schedule-test/index.html");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
});

// Written 10 Dec 2026, 3 pm India time.
const AUTHORED = "2026-12-10T09:30:00.000Z";

type Unit = "h" | "d" | "wk" | "mo";
interface Step {
  sequence?: number;
  dose_and_rate?: unknown;
  legacy_taper_dose?: unknown;
  timing: {
    repeat: {
      frequency: number;
      period: number;
      period_unit: "d";
      bounds_duration?: { value: string; unit: Unit };
      bounds_range?: {
        low: { value: string; unit: Unit };
        high: { value: string; unit: Unit };
      };
      bounds_period?: { start?: string; end?: string };
    };
  };
}

const tablets = { code: "{tbl}", display: "tablets", system: "u" };
const mg = { code: "mg", display: "milligram", system: "u" };

/** One tablet once a day, for the given bound. */
function step(
  bound: Pick<
    Step["timing"]["repeat"],
    "bounds_duration" | "bounds_range" | "bounds_period"
  >,
  extra: Partial<Step> = {},
): Step {
  return {
    as_needed_boolean: false,
    dose_and_rate: {
      type: "ordered",
      dose_quantity: { value: "1", unit: tablets },
    },
    timing: { repeat: { frequency: 1, period: 1, period_unit: "d", ...bound } },
    ...extra,
  } as Step;
}
const range = (low: number, high: number, unit: Unit = "d") => ({
  bounds_range: {
    low: { value: String(low), unit },
    high: { value: String(high), unit },
  },
});
const duration = (value: number, unit: Unit = "d") => ({
  bounds_duration: { value: String(value), unit },
});

type Schedule = {
  windows: (
    authored: string,
    steps: Step[],
  ) => { start: string; end?: string }[];
  activeWindow: (
    authored: string,
    steps: Step[],
  ) => { start: string; end?: string };
  saved: (authored: string, steps: Step[], id?: string) => Promise<Step[]>;
  copied: (steps: Step[]) => Step[];
  errors: (
    steps: Step[],
    authored?: string,
  ) => { field_key?: string; error: string }[];
  typed: (text: string) => string[];
  draftError: (low: string, high: string, unit: Unit) => string | undefined;
  template: (steps: Step[], id?: string) => Step[];
  fromTemplate: (steps: Step[], meta?: Record<string, unknown>) => Step[];
  templateMeta: (meta?: Record<string, unknown>) => Record<string, unknown>;
  dosage: (step: Step) => string;
  duration: (step: Step, ranges?: "length" | "order") => string;
  applyRequester: (
    medications: Row[],
    requester: User,
  ) => Promise<{
    rows: { id?: string; requester?: string; dirty: boolean }[];
    shared?: string;
    sent: { id?: string; requester?: string }[];
  }>;
};

interface User {
  id: string;
  username: string;
  first_name: string;
  last_name: string;
}
interface Row {
  id?: string;
  status: string;
  requester: User;
  dirty?: boolean;
  dosage_instruction: Step[];
  medication: { code: string; display: string; system: string };
}

/** Calls the fixture's schedule code in the page. */
function call<K extends keyof Schedule>(
  page: Page,
  name: K,
  ...args: Parameters<Schedule[K]>
): Promise<Awaited<ReturnType<Schedule[K]>>> {
  return page.evaluate(
    ([name, args]) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).schedule[name](...args),
    [name, args] as const,
  );
}

test.describe("a range of days is how long a step lasts", () => {
  test("an old 5–7 day order starts the day it was written", async ({
    page,
  }) => {
    expect(await call(page, "windows", AUTHORED, [step(range(5, 7))])).toEqual([
      { start: AUTHORED, end: "2026-12-17T09:30:00.000Z" },
    ]);
  });

  test("a new order's Day 4–6 is saved as its dates and read back as them", async ({
    page,
  }) => {
    const [saved] = await call(page, "saved", AUTHORED, [step(range(4, 6))]);
    expect(saved.timing.repeat.bounds_range).toBeUndefined();
    expect(saved.timing.repeat.bounds_period).toEqual({
      start: "2026-12-13T00:00:00.000Z",
      end: "2026-12-15T23:59:59.999Z",
    });
    // 13 Dec, midnight, to the end of 15 Dec, India time.
    expect(await call(page, "windows", AUTHORED, [saved])).toEqual([
      { start: "2026-12-12T18:30:00.000Z", end: "2026-12-15T18:29:59.999Z" },
    ]);
  });

  test("a day range taper keeps its days, and the dose after it follows on", async ({
    page,
  }) => {
    const saved = await call(page, "saved", AUTHORED, [
      step(range(1, 3), { sequence: 1 }),
      step(duration(5), { sequence: 2 }),
    ]);
    expect(saved[0].timing.repeat.bounds_period).toEqual({
      start: "2026-12-10T00:00:00.000Z",
      end: "2026-12-12T23:59:59.999Z",
    });
    expect(saved[1].timing.repeat.bounds_duration).toEqual({
      value: "5",
      unit: "d",
    });
    expect(await call(page, "windows", AUTHORED, saved)).toEqual([
      { start: "2026-12-09T18:30:00.000Z", end: "2026-12-12T18:29:59.999Z" },
      { start: "2026-12-12T18:29:59.999Z", end: "2026-12-17T18:29:59.999Z" },
    ]);
  });

  test("hour ranges that follow on are saved as exact hours", async ({
    page,
  }) => {
    const saved = await call(page, "saved", AUTHORED, [
      step(range(1, 6, "h"), { sequence: 1 }),
      step(range(7, 12, "h"), { sequence: 2 }),
    ]);
    expect(saved.map((s) => s.timing.repeat.bounds_duration)).toEqual([
      { value: "6", unit: "h" },
      { value: "6", unit: "h" },
    ]);
    expect(await call(page, "windows", AUTHORED, saved)).toEqual([
      { start: AUTHORED, end: "2026-12-10T15:30:00.000Z" },
      { start: "2026-12-10T15:30:00.000Z", end: "2026-12-10T21:30:00.000Z" },
    ]);
  });

  test("an hour range after a gap is an error, not widened to whole days", async ({
    page,
  }) => {
    // 9 pm to midnight: saved as 10 Dec, it could be given from midnight.
    const steps = [
      step(range(1, 3, "h"), { sequence: 1 }),
      step(range(7, 9, "h"), { sequence: 2 }),
    ];
    const errors = await call(page, "errors", steps, AUTHORED);
    expect(errors.filter((e) => e.field_key?.endsWith(".duration"))).toEqual([
      {
        field_key: "dosage_instruction[1].duration",
        error:
          "An hour range must start with the order or right after the dose before. Use a duration or fixed dates instead.",
      },
    ]);
    // Nothing saves it wider than written.
    await expect(call(page, "saved", AUTHORED, steps)).rejects.toThrow(
      /Dose 2 can't be saved/,
    );
  });

  test("hour ranges that follow on have no error", async ({ page }) => {
    const errors = await call(
      page,
      "errors",
      [
        step(range(1, 6, "h"), { sequence: 1 }),
        step(range(7, 12, "h"), { sequence: 2 }),
      ],
      AUTHORED,
    );
    expect(errors.filter((e) => e.field_key?.endsWith(".duration"))).toEqual(
      [],
    );
  });

  test("a range past the last date there is is an error, not a crash", async ({
    page,
  }) => {
    const errors = await call(
      page,
      "errors",
      [step(range(1, 99999999))],
      AUTHORED,
    );
    expect(errors.filter((e) => e.field_key?.endsWith(".duration"))).toEqual([
      {
        field_key: "dosage_instruction[0].duration",
        error: "This range is too long. Enter a shorter one.",
      },
    ]);
    // Neither typed nor in the range editor is it offered: as hours (about
    // 11,000 years) it still ends on a date.
    expect(await call(page, "typed", "1-99999999")).toEqual([
      "Hour 1–99999999",
    ]);
    expect(await call(page, "draftError", "1", "99999999", "d")).toBe(
      "range_too_long",
    );
    // 1–3 still is.
    expect(await call(page, "typed", "1-3")).toEqual([
      "Day 1–3",
      "Hour 1–3",
      "Week 1–3",
      "Month 1–3",
    ]);
    expect(await call(page, "draftError", "1", "3", "d")).toBeUndefined();
  });

  test("a saved order is sent as it is", async ({ page }) => {
    const saved = await call(
      page,
      "saved",
      AUTHORED,
      [step(range(5, 7))],
      "saved-order",
    );
    expect(saved[0].timing.repeat.bounds_range).toEqual(
      range(5, 7).bounds_range,
    );
  });

  test("a template from a saved 5–7 day order keeps its 7 days", async ({
    page,
  }) => {
    const [fromSaved] = await call(
      page,
      "template",
      [step(range(5, 7))],
      "saved-order",
    );
    expect(fromSaved.timing.repeat.bounds_range).toBeUndefined();
    expect(fromSaved.timing.repeat.bounds_duration).toEqual({
      value: "7",
      unit: "d",
    });
    // A new order's Day 5–7 stays days of the order.
    const [fromNew] = await call(page, "template", [step(range(5, 7))]);
    expect(fromNew.timing.repeat.bounds_range).toEqual(
      range(5, 7).bounds_range,
    );
  });

  test("an older template's 5–7 day range fills the form as 7 days", async ({
    page,
  }) => {
    // Written before ranges were days of the order: no marker in its meta.
    const [step0] = await call(page, "fromTemplate", [step(range(5, 7))]);
    expect(step0.timing.repeat.bounds_range).toBeUndefined();
    expect(step0.timing.repeat.bounds_duration).toEqual({
      value: "7",
      unit: "d",
    });
    // So it's saved as 7 days from the order, not as days 5 to 7.
    const [saved] = await call(page, "saved", AUTHORED, [step0]);
    expect(saved.timing.repeat.bounds_period).toBeUndefined();
    expect(saved.timing.repeat.bounds_duration).toEqual({
      value: "7",
      unit: "d",
    });
  });

  test("a template written now keeps its Day 5–7, and says so", async ({
    page,
  }) => {
    const meta = await call(page, "templateMeta", { source: "form" });
    // Its own meta is kept, with the marker added.
    expect(meta).toEqual({ source: "form", medication_ranges: "order" });
    const [step0] = await call(page, "fromTemplate", [step(range(5, 7))], meta);
    expect(step0.timing.repeat.bounds_range).toEqual(range(5, 7).bounds_range);
  });

  test("re-prescribing an old 5–7 day order runs it for 7 days", async ({
    page,
  }) => {
    const [copy] = await call(page, "copied", [step(range(5, 7))]);
    expect(copy.timing.repeat.bounds_range).toBeUndefined();
    expect(copy.timing.repeat.bounds_duration).toEqual({
      value: "7",
      unit: "d",
    });
  });
});

test("a saved range reads as how long it lasts, a new one as its days", async ({
  page,
}) => {
  expect(await call(page, "duration", step(range(5, 7)))).toBe("5–7 days");
  expect(await call(page, "duration", step(range(5, 7)), "order")).toBe(
    "Day 5–7",
  );
});

test.describe("steps", () => {
  test("old steps without a sequence run at the same time", async ({
    page,
  }) => {
    const steps = [step(duration(5)), step(duration(5))];
    const end = "2026-12-15T09:30:00.000Z";
    expect(await call(page, "windows", AUTHORED, steps)).toEqual([
      { start: AUTHORED, end },
      { start: AUTHORED, end },
    ]);
    expect(await call(page, "activeWindow", AUTHORED, steps)).toEqual({
      start: AUTHORED,
      end,
    });
  });

  test("numbered steps run one after another", async ({ page }) => {
    expect(
      await call(page, "windows", AUTHORED, [
        step(duration(5), { sequence: 1 }),
        step(duration(5), { sequence: 2 }),
      ]),
    ).toEqual([
      { start: AUTHORED, end: "2026-12-15T09:30:00.000Z" },
      { start: "2026-12-15T09:30:00.000Z", end: "2026-12-20T09:30:00.000Z" },
    ]);
  });
});

test.describe("dose ranges", () => {
  const doseRange = (low: string, high: string, unit = tablets) => ({
    dose_and_rate: {
      type: "ordered",
      dose_range: {
        low: { value: low, unit },
        high: { value: high, unit },
      },
    },
  });

  test("a range reads as how much each time, without the taper arrow", async ({
    page,
  }) => {
    expect(
      await call(page, "dosage", step(duration(5), doseRange("1", "2"))),
    ).toBe("1–2 tablets");
  });

  test("an old taper reads as one", async ({ page }) => {
    expect(
      await call(page, "dosage", step(duration(5), doseRange("40", "10", mg))),
    ).toBe("40 milligram → 10 milligram (taper)");
  });

  test("an old taper re-prescribed asks for its dose again", async ({
    page,
  }) => {
    const taper = step(duration(5), doseRange("40", "10", mg));
    const [copy] = await call(page, "copied", [taper]);
    expect(copy.dose_and_rate).toEqual({
      type: "ordered",
      dose_quantity: { value: "", unit: mg },
    });
    expect(copy.legacy_taper_dose).toEqual(
      doseRange("40", "10", mg).dose_and_rate.dose_range,
    );

    const errors = await call(page, "errors", [copy]);
    expect(
      errors.filter((e) => e.field_key === "dosage_instruction[0].dose"),
    ).toEqual([
      {
        field_key: "dosage_instruction[0].dose",
        error:
          "Was a taper: 40 milligram → 10 milligram. Enter the dose again.",
      },
    ]);

    // What it was is never saved.
    const [saved] = await call(page, "saved", AUTHORED, [copy]);
    expect(saved).not.toHaveProperty("legacy_taper_dose");
  });

  test("a typed range larger at its start is still an error", async ({
    page,
  }) => {
    const errors = await call(page, "errors", [
      step(duration(5), doseRange("4", "1")),
    ]);
    expect(
      errors.find((e) => e.field_key === "dosage_instruction[0].dose")?.error,
    ).toBe("The maximum dose can't be smaller than the minimum.");
  });
});

test.describe("requester for all entries", () => {
  const user = (username: string): User => ({
    id: `${username}-id`,
    username,
    first_name: username,
    last_name: "",
  });
  const row = (requester: User, id?: string): Row => ({
    id,
    status: "active",
    requester,
    dirty: false,
    dosage_instruction: [step(duration(5))],
    medication: { code: "x", display: "Paracetamol", system: "s" },
  });

  test("sets the new medicines, and leaves a saved order alone", async ({
    page,
  }) => {
    const author = user("author");
    const result = await call(
      page,
      "applyRequester",
      [
        row(author, "saved-order"),
        row(author),
        { ...row(user("someone")), dirty: true },
      ],
      user("prescriber"),
    );
    expect(result.rows).toEqual([
      { id: "saved-order", requester: "author", dirty: false },
      { requester: "prescriber", dirty: true },
      { requester: "prescriber", dirty: true },
    ]);
    expect(result.shared).toBe("prescriber");
    // The saved order isn't sent again, so it isn't rewritten.
    expect(result.sent).toEqual([
      { requester: "prescriber-id" },
      { requester: "prescriber-id" },
    ]);
  });

  test("a medicine marked entered in error isn't set", async ({ page }) => {
    const result = await call(
      page,
      "applyRequester",
      [
        row(user("author")),
        { ...row(user("author")), status: "entered_in_error" },
      ],
      user("prescriber"),
    );
    expect(result.rows.map((r) => r.requester)).toEqual([
      "prescriber",
      "author",
    ]);
  });
});
