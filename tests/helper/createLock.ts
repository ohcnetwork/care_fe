import { setTimeout as delay } from "node:timers/promises";
import { ApiError } from "tests/helper/roleUser";

/**
 * Care creates one patient at a time, and one encounter at a time per
 * facility. A create that arrives while another one runs is refused at once
 * with 400 and one of these messages, and rolled back, so it is safe to send
 * it again.
 */
const CREATE_LOCKED = [
  "Patient creation failed, try again after a while",
  "Encounter creation failed, try again after a while",
];

/** Whether a response is Care's refusal of a create that met the lock. */
export function isCreateLocked(status: number, body: string): boolean {
  return (
    status === 400 && CREATE_LOCKED.some((message) => body.includes(message))
  );
}

/**
 * How long to wait before retrying a create that met the lock, or
 * `undefined` once the retries are used up. With several workers creating at
 * once on a loaded backend, a few quick retries are not enough: the waits
 * double up to 4 s, with jitter so that the workers spread out, for about
 * 20 s in all.
 */
function retryDelay(attempt: number): number | undefined {
  if (attempt >= 8) return undefined;
  return Math.min(250 * 2 ** attempt, 4000) + Math.random() * 250;
}

/**
 * Calls `create`, which sends one patient or encounter create and throws an
 * {@link ApiError} when the response is not 2xx, again while Care refuses it
 * for its create lock (and only then). Returns what `create` returns.
 */
export async function retryOnCreateLock<T>(
  create: () => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await create();
    } catch (error) {
      const wait = retryDelay(attempt);
      if (
        wait === undefined ||
        !(error instanceof ApiError) ||
        !isCreateLocked(error.status, error.body)
      ) {
        throw error;
      }
      await delay(wait);
    }
  }
}
