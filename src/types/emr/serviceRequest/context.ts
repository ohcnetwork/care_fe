import type { ServiceRequestReadSpec } from "./serviceRequest";

/** The inspected API only supplies patient identity through its encounter. */
export function getServiceRequestPatient(
  request: Pick<ServiceRequestReadSpec, "encounter">,
) {
  return request.encounter?.patient ?? null;
}
