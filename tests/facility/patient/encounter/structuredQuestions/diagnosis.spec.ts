import { test } from "@playwright/test";

import { conditionQuestionSuite } from "./conditionQuestionSuite";

// Use the authenticated state
test.use({ storageState: "tests/.auth/user.json" });

// The Symptom question shares this layout and suite (symptom.spec.ts).
conditionQuestionSuite("diagnosis");
