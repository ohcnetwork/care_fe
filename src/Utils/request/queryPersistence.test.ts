import { QueryClient } from "@tanstack/react-query";
import type { PersistedClient } from "@tanstack/react-query-persist-client";
import assert from "node:assert/strict";
import { test } from "node:test";

import { persistQueryCache } from "./queryPersistence";

async function setup(saved?: PersistedClient) {
  const queryClient = new QueryClient();
  const snapshots: PersistedClient[] = [];
  await persistQueryCache({
    queryClient,
    buster: "current",
    persister: {
      restoreClient: () => saved,
      persistClient: (snapshot) => {
        snapshots.push(snapshot);
      },
      removeClient: () => {},
    },
  });
  return { queryClient, snapshots };
}

test("one snapshot per burst retains only opted-in queries and their final state", async () => {
  const { queryClient, snapshots } = await setup();
  queryClient.setQueryDefaults(["tagConfig"], { meta: { persist: true } });
  queryClient.setQueryData(["patient"], "private");
  for (let id = 0; id < 100; id++) {
    queryClient.setQueryData(["tagConfig", id], id);
  }
  queryClient.setQueryData(["tagConfig", 0], "updated");
  await Promise.resolve();

  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].clientState.queries.length, 100);
  assert.equal(snapshots[0].clientState.queries[0].state.data, "updated");

  const restored = await setup(snapshots[0]);
  assert.equal(restored.snapshots.length, 0);
  assert.equal(restored.queryClient.getQueryData(["patient"]), undefined);
  assert.equal(restored.queryClient.getQueryData(["tagConfig", 0]), "updated");
  await restored.queryClient.invalidateQueries();
  assert.equal(restored.snapshots.length, 1);
  assert.ok(
    restored.snapshots[0].clientState.queries.every(
      ({ state }) => state.isInvalidated,
    ),
  );
  restored.queryClient.clear();
  await Promise.resolve();
  assert.deepEqual(restored.snapshots[1].clientState.queries, []);
});

test("paused mutations are still saved and removed", async () => {
  const { queryClient, snapshots } = await setup();
  const cache = queryClient.getMutationCache();
  const mutation = cache.build(queryClient, { mutationKey: ["write"] });
  mutation.state.isPaused = true;
  await Promise.resolve();
  assert.deepEqual(
    snapshots[0].clientState.mutations.map((m) => m.mutationKey),
    [["write"]],
  );
  cache.remove(mutation);
  await Promise.resolve();
  assert.deepEqual(snapshots[1].clientState.mutations, []);
});
