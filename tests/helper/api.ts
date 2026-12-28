import { getApiHeaders, getApiUrl } from "tests/helper/utils";

/**
 * The backend takes billing and inventory row locks with
 * `select_for_update(nowait=True)` (care/emr/locks/), so a write that meets
 * another worker's write on the same row (for example the facility's invoice
 * number) fails at once with 423 Locked. The request is rolled back and
 * changed nothing, so it is safe to send it again once the other write has
 * committed.
 */
const LOCKED_RETRY_DELAYS_MS = [100, 250, 500, 1000, 2000];

/**
 * Sends a request to the backend as the admin user of
 * `tests/.auth/user.json` and returns the JSON response. `path` starts with
 * `/api/v1/` and may carry a query string. Retries 423 Locked responses and
 * throws with the status and body on any other failure.
 */
export async function apiRequest<T>(
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  body?: unknown,
): Promise<T> {
  const send = () =>
    fetch(`${getApiUrl()}${path}`, {
      method,
      headers: getApiHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  let res = await send();
  for (const delay of LOCKED_RETRY_DELAYS_MS) {
    if (res.status !== 423) break;
    await res.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, delay));
    res = await send();
  }
  if (!res.ok) {
    throw new Error(
      `${method} ${path} failed: ${res.status} — ${await res.text()}`,
    );
  }
  return (await res.json()) as T;
}

/** GETs a paginated list endpoint as admin and returns its `results`. */
export async function apiList<T>(path: string): Promise<T[]> {
  return (await apiRequest<{ results: T[] }>("GET", path)).results;
}
