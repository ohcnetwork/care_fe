import assert from "node:assert/strict";
import test from "node:test";

import { getServiceRequestPatient } from "../src/types/emr/serviceRequest/context";
import type { ServiceRequestReadSpec } from "../src/types/emr/serviceRequest/serviceRequest";

test("a legitimate request without an encounter supplies no invented patient identity", () => {
  const request = { encounter: null } satisfies Pick<
    ServiceRequestReadSpec,
    "encounter"
  >;
  assert.equal(getServiceRequestPatient(request), null);
});

test("encounter-backed requests preserve the authoritative patient object", () => {
  const patient = { id: "patient-from-encounter", name: "Synthetic patient" };
  const request = { encounter: { patient } } as Pick<
    ServiceRequestReadSpec,
    "encounter"
  >;
  assert.equal(getServiceRequestPatient(request), patient);
});
