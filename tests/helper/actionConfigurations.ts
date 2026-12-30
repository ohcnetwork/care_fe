import { ApiError, apiRequest } from "tests/helper/roleUser";

/**
 * Instance action configurations (Admin Dashboard > Actions) through the
 * API, as the admin superuser.
 *
 * A configuration runs on EVERY appointment booked anywhere in the
 * instance, including the bookings of specs running in parallel. Give each
 * one a condition only the test's own patient matches
 * ({@link patientNameCondition}) and delete it in `finally`.
 */

export interface ActionConfigurationStep {
  slug: string;
  params: Record<string, unknown>;
  /** The context path the step runs on: `self` (the appointment) or `patient`. */
  context: string;
}

export interface ActionConfiguration {
  id: string;
  name: string;
  description?: string;
  action_context: string;
  performable: boolean;
  actions: { condition: string; instructions: ActionConfigurationStep[] }[];
  created_by?: { username: string } | null;
  updated_by?: { username: string } | null;
}

/** A condition that holds only for the patient with exactly this name. */
export function patientNameCondition(name: string): string {
  return `patient["name"] == ${JSON.stringify(name)}`;
}

/** The "Log a message (test)" step, the message step of appointment configurations. */
export function logMessageStep(message: string): ActionConfigurationStep {
  return { slug: "logging", params: { message }, context: "self" };
}

/** The "Tag the patient" step, reached through the appointment's patient. */
export function tagPatientStep(tagId: string): ActionConfigurationStep {
  return { slug: "tag_patient", params: { tag: tagId }, context: "patient" };
}

/** Creates an appointment action configuration with one action. */
export function createActionConfiguration({
  name,
  description = "",
  performable = false,
  condition,
  steps,
}: {
  name: string;
  description?: string;
  performable?: boolean;
  condition: string;
  steps: ActionConfigurationStep[];
}): Promise<ActionConfiguration> {
  return apiRequest<ActionConfiguration>("/api/v1/action_configuration/", {
    body: {
      name,
      description,
      performable,
      action_context: "APPOINTMENT",
      facility: null,
      actions: [{ condition, instructions: steps }],
    },
  });
}

/** Reads a configuration; `undefined` once it is deleted. */
export async function getActionConfiguration(
  id: string,
): Promise<ActionConfiguration | undefined> {
  try {
    return await apiRequest<ActionConfiguration>(
      `/api/v1/action_configuration/${id}/`,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return undefined;
    throw error;
  }
}

/** Deletes a configuration if it still exists (for `finally` blocks). */
export async function deleteActionConfiguration(id: string): Promise<void> {
  try {
    await apiRequest(`/api/v1/action_configuration/${id}/`, {
      method: "DELETE",
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return;
    throw error;
  }
}
