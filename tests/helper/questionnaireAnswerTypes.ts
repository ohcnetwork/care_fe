import { expect, type Locator } from "@playwright/test";

/** Question types that take an answer (group, display and structured excluded). */
export type AnswerType =
  | "string"
  | "text"
  | "url"
  | "integer"
  | "decimal"
  | "boolean"
  | "date"
  | "dateTime"
  | "time"
  | "choice"
  | "quantity";

interface InputCounts {
  textbox: number;
  spinbutton: number;
  radio: number;
  datePicker: number;
  time: number;
  unit: number;
}

const NO_INPUTS: InputCounts = {
  textbox: 0,
  spinbutton: 0,
  radio: 0,
  datePicker: 0,
  time: 0,
  unit: 0,
};

function expectedInputs(type: AnswerType, optionCount: number): InputCounts {
  switch (type) {
    case "string":
    case "text":
    case "url":
      return { ...NO_INPUTS, textbox: 1 };
    case "integer":
    case "decimal":
      return { ...NO_INPUTS, spinbutton: 1 };
    case "boolean":
      return { ...NO_INPUTS, radio: 2 };
    case "date":
      return { ...NO_INPUTS, datePicker: 1 };
    // Time inputs also expose the textbox role.
    case "dateTime":
      return { ...NO_INPUTS, datePicker: 1, time: 1, textbox: 1 };
    case "time":
      return { ...NO_INPUTS, time: 1, textbox: 1 };
    case "choice":
      return { ...NO_INPUTS, radio: optionCount };
    // A bounded unit value set shows its units as radio chips.
    case "quantity":
      return { ...NO_INPUTS, spinbutton: 1, radio: optionCount, unit: 1 };
  }
}

/**
 * Asserts that a question's canvas block renders exactly the input its
 * answer type calls for, and no input of another type. `block` is a leaf
 * block from `questionBlock`; `optionCount` is a choice question's options
 * or a quantity question's unit chips.
 */
export async function expectAnswerInput(
  block: Locator,
  type: AnswerType,
  { optionCount = 0 }: { optionCount?: number } = {},
): Promise<void> {
  await expect(block).toHaveCount(1);
  const expected = expectedInputs(type, optionCount);
  await expect(block.getByRole("textbox")).toHaveCount(expected.textbox);
  await expect(block.getByRole("spinbutton")).toHaveCount(expected.spinbutton);
  await expect(block.getByRole("radio")).toHaveCount(expected.radio);
  await expect(
    block.getByRole("button", { name: "Pick a date", exact: true }),
  ).toHaveCount(expected.datePicker);
  await expect(block.locator('input[type="time"]')).toHaveCount(expected.time);
  await expect(
    block
      .getByRole("radiogroup", { name: "Unit", exact: true })
      .or(block.getByRole("combobox", { name: "Unit", exact: true })),
  ).toHaveCount(expected.unit);
  if (type === "boolean") {
    for (const name of ["Yes", "No"]) {
      await expect(block.getByRole("radio", { name, exact: true })).toHaveCount(
        1,
      );
    }
  }
  if (type === "text") {
    await expect(block.locator("textarea")).toHaveCount(1);
  }
}
