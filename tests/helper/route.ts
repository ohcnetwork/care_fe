import type { Route } from "@playwright/test";

/**
 * Errors a route handler gets when the page, its context or the fetched
 * response goes away while the handler still runs: the test ended, or the
 * page navigated and Playwright disposed the response the handler reads.
 */
const TEARDOWN_ERROR =
  /has been disposed|has been closed|Test ended|Request context disposed/;

export function isTeardownError(error: unknown): boolean {
  // A failed `expect` carries matcherResult. Its message can quote a response
  // body that happens to contain one of these phrases: keep it a failure.
  if (error instanceof Error && "matcherResult" in error) return false;
  // A JSON parse error quotes the body it failed on: keep it a failure too.
  if (error instanceof SyntaxError) return false;
  // Only the first line: Playwright appends a call log that can quote headers.
  return (
    error instanceof Error && TEARDOWN_ERROR.test(error.message.split("\n")[0])
  );
}

/**
 * Wraps a `page.route` handler that calls `route.fetch()`, so a teardown
 * error (for example "Response has been disposed" when the test ends while
 * the handler reads the real response) does not fail the test, and aborts the
 * route so it does not stay unanswered. Every other
 * error, including a failed `expect`, still fails it.
 */
export function guardRoute<Args extends unknown[]>(
  handler: (route: Route, ...args: Args) => Promise<unknown>,
): (route: Route, ...args: Args) => Promise<void> {
  return async (route, ...args) => {
    try {
      await handler(route, ...args);
    } catch (error) {
      if (!isTeardownError(error)) throw error;
      // Settle the route, so `unrouteAll({ behavior: "wait" })` does not wait
      // forever for a route this handler will no longer answer. It throws when
      // the page is gone or the route was already handled: nothing to settle.
      await route.abort().catch(() => {});
    }
  };
}
