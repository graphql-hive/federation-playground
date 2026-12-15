export type Engine = "js" | "rust"

export type EngineInfo = {
  id: Engine
  /** Short label for the engine switch. */
  label: string
  /** Longer description, for tooltips. */
  description: string
  packageName: string
  /** Where the library is loaded from at runtime. */
  cdnName: string
}

export const ENGINES: Record<Engine, EngineInfo> = {
  js: {
    id: "js",
    label: "JS",
    description: "@theguild/federation-composition (TypeScript)",
    packageName: "@theguild/federation-composition",
    cdnName: "esm.sh",
  },
  rust: {
    id: "rust",
    label: "Rust",
    description: "@graphql-hive/federation-composition-wasm (Rust compiled to WebAssembly)",
    packageName: "@graphql-hive/federation-composition-wasm",
    cdnName: "jsDelivr",
  },
}

export const DEFAULT_ENGINE: Engine = "js"

export function isEngine(value: unknown): value is Engine {
  return value === "js" || value === "rust"
}

/** IndexedDB settings key holding the selected version of an engine. */
export function versionSettingKey(engine: Engine): string {
  // "version" predates the Rust engine; keep it for the JS engine.
  return engine === "js" ? "version" : `version:${engine}`
}

export function librarySpec(engine: Engine, version: string): string {
  return `${ENGINES[engine].packageName}@${version}`
}
