import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  type DateInputOptions,
  parseDateInput,
  relativeDistance,
} from "./date-input-parser";

// Friday, 4 Dec 2026, mid-afternoon: parsed dates are the local start of day.
const TODAY = new Date(2026, 11, 4, 15, 30);

const ymd = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

function parsesTo(
  text: string,
  expected: string,
  options?: DateInputOptions,
  today = TODAY,
) {
  const result = parseDateInput(text, today, options);
  assert.ok("date" in result, `${text} → ${JSON.stringify(result)}`);
  assert.equal(ymd(result.date), expected, text);
  assert.equal(result.date.getHours(), 0, `${text} is the start of the day`);
}

function failsWith(
  text: string,
  error: string,
  options?: DateInputOptions,
  today = TODAY,
) {
  assert.deepEqual(parseDateInput(text, today, options), { error }, text);
}

describe("dates, day before month", () => {
  test("slashes, dashes and dots with four-digit years", () => {
    parsesTo("14/11/2026", "2026-11-14");
    parsesTo("14-11-2026", "2026-11-14");
    parsesTo("14.11.2026", "2026-11-14");
    parsesTo("4/3/2025", "2025-03-04");
    parsesTo("  14/11/2026  ", "2026-11-14");
  });

  test("two-digit years", () => {
    parsesTo("14-11-26", "2026-11-14");
    parsesTo("14/11/25", "2025-11-14");
    parsesTo("1.1.00", "2000-01-01");
  });

  test("compact digits, as the range picker accepts", () => {
    parsesTo("14112026", "2026-11-14");
    parsesTo("141125", "2025-11-14");
  });

  test("day and month take the current year", () => {
    parsesTo("14/11", "2026-11-14");
    parsesTo("1-1", "2026-01-01");
    parsesTo("3.12", "2026-12-03");
  });

  test("month names, short or long, any case", () => {
    parsesTo("12 mar 2025", "2025-03-12");
    parsesTo("12 march 25", "2025-03-12");
    parsesTo("12 MAR 2025", "2025-03-12");
    parsesTo("12 Mar, 2025", "2025-03-12");
    parsesTo("12th march 2025", "2025-03-12");
    parsesTo("1 sept 2024", "2024-09-01");
    parsesTo("12 mar", "2026-03-12");
    parsesTo("12mar2025".replace("mar", " mar "), "2025-03-12");
  });

  test("mixed separators are not a date", () => {
    failsWith("14/11-2026", "unrecognised");
  });
});

describe("durations, counted back from today", () => {
  test("days", () => {
    parsesTo("3d", "2026-12-01");
    parsesTo("3 days", "2026-12-01");
    parsesTo("3 days ago", "2026-12-01");
    parsesTo("1 day", "2026-12-03");
    parsesTo("0d", "2026-12-04");
  });

  test("weeks", () => {
    parsesTo("2w", "2026-11-20");
    parsesTo("2 weeks ago", "2026-11-20");
    parsesTo("1 wk", "2026-11-27");
  });

  test("months", () => {
    parsesTo("6m", "2026-06-04");
    parsesTo("6 mo", "2026-06-04");
    parsesTo("6 months", "2026-06-04");
    parsesTo("6 months ago", "2026-06-04");
  });

  test("years", () => {
    parsesTo("1y", "2025-12-04");
    parsesTo("1 yr", "2025-12-04");
    parsesTo("1 year ago", "2025-12-04");
    parsesTo("10 years", "2016-12-04");
  });

  test("months and years clamp to the last day of the month", () => {
    const march31 = new Date(2026, 2, 31);
    parsesTo("1m", "2026-02-28", {}, march31);
    parsesTo("1 month", "2024-02-29", {}, new Date(2024, 2, 31));
    parsesTo("1y", "2023-02-28", {}, new Date(2024, 1, 29));
    parsesTo("4y", "2020-02-29", {}, new Date(2024, 1, 29));
  });

  test("are off when relative input is off", () => {
    failsWith("3 days", "unrecognised", { relative: false });
    // Could still become "3 Dec".
    failsWith("3d", "incomplete", { relative: false });
    failsWith("2 weeks ago", "unrecognised", { relative: false });
  });
});

describe("shortcuts", () => {
  test("today and yesterday", () => {
    parsesTo("today", "2026-12-04");
    parsesTo("t", "2026-12-04");
    parsesTo("T", "2026-12-04");
    parsesTo("yesterday", "2026-12-03");
    parsesTo("y", "2026-12-03");
  });

  test("yesterday crosses a month and a year", () => {
    parsesTo("y", "2025-12-31", {}, new Date(2026, 0, 1));
  });
});

describe("impossible dates", () => {
  test("days that don't exist", () => {
    failsWith("31/02/2026", "nonexistent");
    failsWith("30/2/2024", "nonexistent");
    failsWith("31/04/2026", "nonexistent");
    failsWith("32/01/2026", "nonexistent");
    failsWith("00/01/2026", "nonexistent");
    failsWith("14/13/2026", "nonexistent");
    failsWith("31 feb 2025", "nonexistent");
  });

  test("29 February only in leap years", () => {
    parsesTo("29/02/2024", "2024-02-29");
    parsesTo("29/02/2000", "2000-02-29");
    failsWith("29/02/2025", "nonexistent");
    failsWith("29/02/1900", "nonexistent");
    failsWith("29 feb 2023", "nonexistent");
  });

  test("before 1900", () => {
    failsWith("31/12/1899", "before_min");
    failsWith("200y", "before_min");
    parsesTo("1/1/1900", "1900-01-01");
  });
});

describe("future dates", () => {
  const options = { disableFuture: true };

  test("are blocked with disableFuture", () => {
    failsWith("5/12/2026", "future", options);
    failsWith("1/1/2027", "future", options);
    failsWith("25/12", "future", options);
    parsesTo("4/12/2026", "2026-12-04", options);
    parsesTo("today", "2026-12-04", options);
  });

  test("are allowed without it", () => {
    parsesTo("5/12/2026", "2026-12-05");
    parsesTo("25/12", "2026-12-25");
  });

  test("two-digit years stay in the past with disableFuture", () => {
    parsesTo("14/11/40", "1940-11-14", options);
    parsesTo("14/11/26", "2026-11-14", options);
    parsesTo("12 mar 75", "1975-03-12", options);
    // Without it, the year nearest today wins, as date-fns parses.
    parsesTo("14/11/40", "2040-11-14");
    parsesTo("14/11/76", "1976-11-14");
  });

  test("past dates are blocked with disablePast", () => {
    failsWith("y", "past", { disablePast: true });
    parsesTo("t", "2026-12-04", { disablePast: true });
  });
});

describe("bounds", () => {
  test("min and max dates", () => {
    const options = {
      minDate: new Date(2026, 0, 1),
      maxDate: new Date(2026, 5, 30, 18),
    };
    failsWith("31/12/2025", "before_min", options);
    failsWith("1/7/2026", "after_max", options);
    parsesTo("1/1/2026", "2026-01-01", options);
    parsesTo("30/6/2026", "2026-06-30", options);
  });
});

describe("partial and unknown input", () => {
  test("empty", () => {
    failsWith("", "empty");
    failsWith("   ", "empty");
  });

  test("the start of a date or duration is incomplete, not an error", () => {
    for (const text of [
      "1",
      "14",
      "14/",
      "14/11/",
      "14/11/2",
      "14/11/202",
      "1411",
      "tod",
      "yest",
      "3 we",
      "3 weeks a",
      "12 ma",
      "12 mar 2",
      "12 march 202",
      "12t",
      "12th",
      "12th ma",
      "1st m",
    ]) {
      failsWith(text, "incomplete");
    }
  });

  test("anything else is unrecognised", () => {
    for (const text of [
      "abc",
      "3 x",
      "12 foo 2025",
      "14/11/20266",
      "3 weeks later",
      "12th foo",
      // Words on every object, not units.
      "3 constructor",
      "3 constructor ago",
    ]) {
      failsWith(text, "unrecognised");
    }
  });

  test("strict mode keeps the range picker's formats", () => {
    const strict = { relative: false, loose: false };
    parsesTo("14/11/2026", "2026-11-14", strict);
    parsesTo("14112026", "2026-11-14", strict);
    parsesTo("t", "2026-12-04", strict);
    failsWith("14/11", "incomplete", strict);
    failsWith("12 mar 2025", "unrecognised", strict);
  });
});

describe("relativeDistance", () => {
  const distance = (date: Date) => relativeDistance(date, TODAY);

  test("days under a week", () => {
    assert.deepEqual(distance(new Date(2026, 11, 4)), {
      value: 0,
      unit: "day",
    });
    assert.deepEqual(distance(new Date(2026, 11, 3)), {
      value: -1,
      unit: "day",
    });
    assert.deepEqual(distance(new Date(2026, 10, 28)), {
      value: -6,
      unit: "day",
    });
  });

  test("weeks under a month", () => {
    assert.deepEqual(distance(new Date(2026, 10, 27)), {
      value: -1,
      unit: "week",
    });
    assert.deepEqual(distance(new Date(2026, 10, 13)), {
      value: -3,
      unit: "week",
    });
  });

  test("months under a year, then years", () => {
    assert.deepEqual(distance(new Date(2026, 10, 4)), {
      value: -1,
      unit: "month",
    });
    assert.deepEqual(distance(new Date(2026, 5, 4)), {
      value: -6,
      unit: "month",
    });
    assert.deepEqual(distance(new Date(2025, 11, 4)), {
      value: -1,
      unit: "year",
    });
    assert.deepEqual(distance(new Date(2016, 0, 1)), {
      value: -10,
      unit: "year",
    });
  });

  test("future dates count forward", () => {
    assert.deepEqual(distance(new Date(2026, 11, 6)), {
      value: 2,
      unit: "day",
    });
    assert.deepEqual(distance(new Date(2027, 11, 4)), {
      value: 1,
      unit: "year",
    });
  });
});
