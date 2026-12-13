import { JSDOM } from "jsdom";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import {
  ReportConclusionDrafts,
  useConclusionDraft,
} from "../src/pages/Facility/services/serviceRequests/components/ReportConclusionDrafts";
import { useDiagnosticReportDraft } from "../src/pages/Facility/services/serviceRequests/components/useDiagnosticReportDraft";
import type { DiagnosticReportRead } from "../src/types/emr/diagnosticReport/diagnosticReport";

test("pane changes retain the original revision and a save keeps later edits and figures", (t) => {
  const dom = new JSDOM("<main></main>");
  Object.assign(globalThis, { window: dom.window });
  const root = createRoot(dom.window.document.querySelector("main")!);
  t.after(async () => {
    root.unmount();
    await new Promise<void>((resolve) => setImmediate(resolve));
    dom.window.close();
    Reflect.deleteProperty(globalThis, "window");
  });

  const report = { id: "report", modified_date: "v1" } as DiagnosticReportRead;
  let results!: ReturnType<typeof useDiagnosticReportDraft>;
  let viewer!: ReturnType<typeof useDiagnosticReportDraft>;
  let review!: ReturnType<typeof useConclusionDraft>;
  function Editors() {
    results = useDiagnosticReportDraft(report.id, report, []);
    viewer = useDiagnosticReportDraft(report.id, report, []);
    review = useConclusionDraft(report.id, "review");
    return null;
  }
  flushSync(() =>
    root.render(
      createElement(ReportConclusionDrafts, {
        children: createElement(Editors),
      }),
    ),
  );
  flushSync(() => results.setConclusion("First version"));
  assert.equal(review.draft?.base, "v1");

  // The other pane already saw a refetch. Continuing this draft must not
  // allow it to overwrite the other writer's changes.
  flushSync(() => review.setConclusion("Revised", "v2"));
  assert.equal(results.base, "v1");
  assert.equal(results.conclusion, "Revised");

  const figure =
    "Revised\n\n![Slice](care-report-image:e08703c7-7b98-4f85-a61d-4cf7ac96b409/75/center)";
  flushSync(() => results.setConclusion(figure));
  flushSync(() => {
    results.saved(report.id, "Revised", "v3");
    results.resetObservations();
  });
  assert.equal(review.draft?.text, figure);
  assert.equal(results.base, "v3");
  flushSync(() => review.saved(report.id, figure, "v4"));
  assert.equal(review.draft, undefined);

  report.modified_date = "v4";
  flushSync(() => viewer.handleValueChange("measurement", 0, "12"));
  assert.equal(results.observations.measurement[0].value, "12");
  assert.ok(review.resultDraft?.observations);
  const resetSubmittedObservations = results.resetObservations;
  report.modified_date = "v5";
  flushSync(() => results.handleUnitChange("measurement", 0, "mm"));
  flushSync(resetSubmittedObservations);
  assert.equal(viewer.observations.measurement[0].value, "12");
  assert.equal(viewer.observations.measurement[0].unit, "mm");
  assert.equal(viewer.base, "v4");
});
