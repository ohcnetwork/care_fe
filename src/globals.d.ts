declare const __CORE_LOCALE_VERSIONS__: Record<string, string | undefined>;
declare const __CUSTOM_DESCRIPTION_HTML__: string | undefined;

declare module "__federation__" {
  export const __federation_method_getRemote: (
    name: string,
    path: string,
  ) => Promise<unknown>;
  export const __federation_method_setRemote: (
    name: string,
    config: {
      url: () => Promise<string>;
      format: string;
      from: string;
      externalType: string;
    },
  ) => void;
  export const __federation_method_unwrapDefault: <T>(module: T) => T;
}

declare module "virtual:care-local-plugins" {
  import type { PluginManifest } from "@/pluginTypes";
  import type { PlugConfig } from "@/types/plugConfig";

  export const localDevPluginConfigs: PlugConfig[];
  export const localDevPluginManifests: Record<string, PluginManifest>;
}

declare module "virtual:typst-compiler-wasm" {
  /** Gzipped in production builds. */
  const url: string;
  export default url;
}
