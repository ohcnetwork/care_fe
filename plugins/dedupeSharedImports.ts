import MagicString from "magic-string";
import type { Plugin } from "vite";

/**
 * vite-plugin-federation rewrites every import of a shared module into its own
 * top-level `await importShared("react")`, so a chunk can hold thousands of
 * them. Resuming a module that often makes the first load take seconds on
 * iPhones, and Safari crashes intermittently while doing it (JSC
 * llint_slow_path_put_to_scope, seen on iOS 27.3 beta 24C5037i; see ENG-1376).
 * importShared caches each module, so one await per shared module per chunk
 * gives the same values.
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
      const output = new MagicString(code);

      for (const match of code.matchAll(awaitCall)) {
        const [text, fn, , name] = match;
        if (!shared.has(name)) continue;
        if (importShared && importShared !== fn) continue;
        importShared = fn;
        if (!hoisted.has(name)) {
          hoisted.set(name, `__federationShared${hoisted.size}`);
        }
        output.overwrite(
          match.index,
          match.index + text.length,
          hoisted.get(name)!,
        );
      }

      if (hoisted.size === 0) return null;

      const declarations = [...hoisted]
        .map(
          ([name, id]) =>
            `const ${id} = await ${importShared}(${JSON.stringify(name)});`,
        )
        .join("\n");
      output.prepend(`${declarations}\n`);
      return {
        code: output.toString(),
        map: output.generateMap({ hires: true }),
      };
    },
  };
}
