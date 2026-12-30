import type { NotifyEvent } from "@tanstack/react-query";
import {
  type PersistQueryClientRootOptions,
  persistQueryClientRestore,
  persistQueryClientSave,
} from "@tanstack/react-query-persist-client";

export async function persistQueryCache(
  options: PersistQueryClientRootOptions,
) {
  try {
    await persistQueryClientRestore(options);
  } catch {
    // TanStack discards an unreadable snapshot and rethrows. Still subscribe
    // so the next cache change can save a fresh snapshot in this session.
    console.warn("Failed to restore the query cache");
  }

  // TanStack throttles storage writes after scanning the cache. Coalesce
  // synchronous changes before that scan, including bulk invalidation at login.
  let scheduled = false;
  function onChange({ type }: NotifyEvent) {
    if (scheduled || !["added", "updated", "removed"].includes(type)) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      persistQueryClientSave({
        ...options,
        dehydrateOptions: {
          shouldDehydrateQuery: ({ meta }) => meta?.persist === true,
        },
      }).catch((error) => {
        console.warn("Failed to persist query cache", error);
      });
    });
  }

  options.queryClient.getQueryCache().subscribe(onChange);
  options.queryClient.getMutationCache().subscribe(onChange);
}
