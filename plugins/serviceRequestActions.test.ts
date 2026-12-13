import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const root = path.resolve(import.meta.dirname, "..");

test("order-level plugin slot is mounted once outside diagnostic-report rows", () => {
  const text = fs.readFileSync(
    path.join(
      root,
      "src/pages/Facility/services/serviceRequests/ServiceRequestShow.tsx",
    ),
    "utf8",
  );
  const source = ts.createSourceFile(
    "ServiceRequestShow.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const slots: ts.JsxSelfClosingElement[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isJsxSelfClosingElement(node) &&
      node.tagName.getText(source) === "PLUGIN_Component"
    )
      slots.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  const actions = slots.filter((node) =>
    node.attributes.properties.some(
      (attribute) =>
        ts.isJsxAttribute(attribute) &&
        attribute.name.getText(source) === "__name" &&
        attribute.initializer?.getText(source) === '"ServiceRequestActions"',
    ),
  );
  assert.equal(actions.length, 1);
  for (const name of [
    "facilityId",
    "serviceRequestId",
    "patientId",
    "readOnly",
  ]) {
    assert(
      actions[0].attributes.properties.some(
        (attribute) =>
          ts.isJsxAttribute(attribute) &&
          attribute.name.getText(source) === name,
      ),
    );
  }
  assert(actions[0].pos < text.indexOf("<ServiceRequestReportWorkflow"));
});

test("existing singular report slot remains registered alongside additive plural slot", () => {
  const types = fs.readFileSync(path.join(root, "src/pluginTypes.ts"), "utf8");
  assert.match(types, /ServiceRequestAction: ServiceRequestComponentType/);
  assert.match(
    types,
    /ServiceRequestActions: ServiceRequestActionsComponentType/,
  );
  const report = fs.readFileSync(
    path.join(
      root,
      "src/pages/Facility/services/serviceRequests/components/DiagnosticReportItem.tsx",
    ),
    "utf8",
  );
  assert.match(report, /__name="ServiceRequestAction"/);
});
