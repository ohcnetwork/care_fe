import { test } from "@playwright/test";

import { conditionQuestionSuite } from "./conditionQuestionSuite";

test.use({ storageState: "tests/.auth/user.json" });

// The Diagnosis question shares this layout and suite (diagnosis.spec.ts).
conditionQuestionSuite("symptom");
