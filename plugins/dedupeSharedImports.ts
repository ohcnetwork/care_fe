import type { Plugin } from "vite";

/**
 * vite-plugin-federation rewrites every import of a shared module into its own
 * top-level `await importShared("react")`, so a chunk can hold thousands of
 * them. Resuming a module that often makes the first load take seconds on
 * iPhones, and Safari on iOS 27.3 crashes intermittently while doing it (JSC
 * llint_slow_path_put_to_scope). importShared caches each module, so one await
 * per shared module per chunk gives the same values.
 */
export function dedupeSharedImports(sharedModules: string[]): Plugin {
  const shared = new Set(sharedModules);
  const awaitCall =
    /\bawait\s+(importShared[\w$]*)\(\s*(['"`])([^'"`]+)\2\s*\)/g;

  return {
    name: "dedupe-shared-imports",
    enforce: "post",
    apply: "build",
    renderChunk(code) {
      const hoisted = new Map<string, string>();
      let importShared: string | undefined;

      const rewritten = code.replace(
        awaitCall,
        (match, fn: string, _quote, name: string) => {
          if (!shared.has(name)) return match;
          if (importShared && importShared !== fn) return match;
          importShared = fn;
          if (!hoisted.has(name)) {
            hoisted.set(name, `__federationShared${hoisted.size}`);
          }
          return hoisted.get(name)!;
        },
      );

      if (hoisted.size === 0) return null;

      const declarations = [...hoisted]
        .map(
          ([name, id]) =>
            `const ${id} = await ${importShared}(${JSON.stringify(name)});`,
        )
        .join("\n");
      return { code: `${declarations}\n${rewritten}`, map: null };
    },
  };
}
