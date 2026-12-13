import assert from "node:assert/strict";
import test from "node:test";

import { getDiagnosticReportCategory } from "../src/pages/Facility/services/serviceRequests/components/diagnosticReportCategory";
import type { ServiceRequestReadSpec } from "../src/types/emr/serviceRequest/serviceRequest";

const category = (value: string) => value as ServiceRequestReadSpec["category"];

test("imaging requests create reports in the host Radiology service section", () => {
  assert.deepEqual(getDiagnosticReportCategory(category("imaging")), {
    system: "http://terminology.hl7.org/CodeSystem/v2-0074",
    code: "RAD",
    display: "Radiology",
  });
});

test("laboratory requests retain the existing Laboratory service section", () => {
  assert.deepEqual(getDiagnosticReportCategory(category("laboratory")), {
    system: "http://terminology.hl7.org/CodeSystem/v2-0074",
    code: "LAB",
    display: "Laboratory",
  });
});

test("other existing classifications retain the compatibility default", () => {
  for (const value of ["counselling", "surgical_procedure", "education"]) {
    assert.deepEqual(
      getDiagnosticReportCategory(category(value)),
      getDiagnosticReportCategory(category("laboratory")),
    );
  }
});
