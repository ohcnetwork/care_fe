import type { NotifyEvent } from "@tanstack/react-query";
import {
  type PersistQueryClientOptions,
  persistQueryClientRestore,
  persistQueryClientSave,
} from "@tanstack/react-query-persist-client";

// In TanStack 5.109.0, persistQueryClientSubscribe still dehydrates the full
// cache on every change. Remove this helper when TanStack batches snapshots.
export async function persistQueryCache(options: PersistQueryClientOptions) {
  try {
    await persistQueryClientRestore(options);
  } catch {
    // TanStack discards an unreadable snapshot and rethrows. Still subscribe
    // so the next cache change can save a fresh snapshot in this session.
    console.warn("Failed to restore the query cache");
  }

  let scheduled = false;
  function onChange({ type }: NotifyEvent) {
    if (scheduled || !["added", "updated", "removed"].includes(type)) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      persistQueryClientSave(options).catch((error) => {
        console.warn("Failed to persist query cache", error);
      });
    });
  }

  options.queryClient.getQueryCache().subscribe(onChange);
  options.queryClient.getMutationCache().subscribe(onChange);
}
