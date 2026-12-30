import type { ErrorEvent } from "@sentry/browser";
import assert from "node:assert/strict";
import { test } from "node:test";

import { scrubSentryEvent, scrubUrl } from "@/Integrations/sentryScrub";

test("scrubUrl strips query strings and fragments", () => {
  assert.equal(
    scrubUrl("https://care.ohc.network/patients?search=john&tab=files#top"),
    "https://care.ohc.network/patients",
  );
  assert.equal(scrubUrl("/login?redirect=/facility/abc"), "/login");
});

test("scrubUrl replaces UUID path segments with <id>", () => {
  assert.equal(
    scrubUrl(
      "https://care.ohc.network/facility/550e8400-e29b-41d4-a716-446655440000/patient/123E4567-E89B-12D3-A456-426614174000/encounter?tab=notes",
    ),
    "https://care.ohc.network/facility/<id>/patient/<id>/encounter",
  );
  assert.equal(
    scrubUrl("/api/v1/patient/550e8400-e29b-41d4-a716-446655440000/?limit=10"),
    "/api/v1/patient/<id>/",
  );
  assert.equal(
    scrubUrl("/facility/my-facility-123/overview"),
    "/facility/my-facility-123/overview",
  );
});

test("scrubSentryEvent scrubs request URLs, drops headers/cookies/query_string, and scrubs breadcrumbs", () => {
  const input: ErrorEvent = {
    type: undefined,
    request: {
      url: "https://care.ohc.network/facility/550e8400-e29b-41d4-a716-446655440000/overview?token=secret",
      headers: { Authorization: "Bearer secret" },
      cookies: { session: "abc" },
      query_string: "token=secret",
      method: "GET",
    },
    breadcrumbs: [
      {
        category: "navigation",
        data: {
          from: "/facility/550e8400-e29b-41d4-a716-446655440000/patients?q=alice",
          to: "/facility/550e8400-e29b-41d4-a716-446655440000/patient/123e4567-e89b-12d3-a456-426614174000",
        },
      },
      {
        category: "fetch",
        data: {
          url: "/api/v1/files/123e4567-e89b-12d3-a456-426614174000/?download=1",
          status_code: 500,
        },
      },
    ],
  };

  const scrubbed = scrubSentryEvent(input);

  assert.equal(
    scrubbed.request?.url,
    "https://care.ohc.network/facility/<id>/overview",
  );
  assert.equal(scrubbed.request?.method, "GET");
  assert.equal("headers" in (scrubbed.request ?? {}), false);
  assert.equal("cookies" in (scrubbed.request ?? {}), false);
  assert.equal("query_string" in (scrubbed.request ?? {}), false);

  assert.deepEqual(scrubbed.breadcrumbs, [
    {
      category: "navigation",
      data: {
        from: "/facility/<id>/patients",
        to: "/facility/<id>/patient/<id>",
      },
    },
    {
      category: "fetch",
      data: {
        url: "/api/v1/files/<id>/",
        status_code: 500,
      },
    },
  ]);
});

test("scrubSentryEvent drops console breadcrumbs containing redirect URLs", () => {
  const uuid = "550e8400-e29b-41d4-a716-446655440000";
  const queryValue = "secret-token-value";
  const redirectUrl = `https://evil.example/facility/${uuid}/patient?token=${queryValue}`;

  const input: ErrorEvent = {
    type: undefined,
    breadcrumbs: [
      {
        category: "console",
        level: "error",
        message: `Invalid redirect URL: ${redirectUrl}`,
        data: {
          arguments: [`Invalid redirect URL: ${redirectUrl}`],
          logger: "console",
        },
      },
      {
        category: "navigation",
        data: {
          from: `/facility/${uuid}/patients?token=${queryValue}`,
          to: "/login",
        },
      },
    ],
  };

  const scrubbed = scrubSentryEvent(input);
  const serialized = JSON.stringify(scrubbed.breadcrumbs);

  assert.equal(serialized.includes(uuid), false);
  assert.equal(serialized.includes(queryValue), false);
  assert.deepEqual(scrubbed.breadcrumbs, [
    {
      category: "navigation",
      data: {
        from: "/facility/<id>/patients",
        to: "/login",
      },
    },
  ]);
});
