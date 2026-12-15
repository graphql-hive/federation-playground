"use client"

import { parse, GraphQLError, type DocumentNode } from "graphql"
import { ENGINES, librarySpec, type Engine } from "@/lib/engines"

export type CompositionInput = {
  name: string
  sdl: string
}

export type CompositionError = {
  subgraph?: string
  message: string
  code?: string
}

type OutcomeLibrary = { engine: Engine; version: string }

export type CompositionOutcome =
  | { status: "empty" }
  | ({ status: "loading-library" } & OutcomeLibrary)
  | ({ status: "library-error"; message: string } & OutcomeLibrary)
  | ({
      status: "success"
      supergraphSdl: string
      publicSdl: string
      subgraphCount: number
      /** Time spent in the composition call itself, in milliseconds. */
      durationMs: number
    } & OutcomeLibrary)
  | ({ status: "errors"; errors: CompositionError[] } & OutcomeLibrary)

type ParsedService = { name: string; sdl: string; typeDefs: DocumentNode }

type NormalizedResult =
  | { ok: true; supergraphSdl: string; publicSdl: string }
  | { ok: false; errors: CompositionError[] }

/** Both engines, wrapped in one shape. */
type LoadedModule = {
  compose: (services: ParsedService[]) => NormalizedResult
}

const moduleCache = new Map<string, Promise<LoadedModule>>()
const loadedLibraries = new Set<string>()

export function isVersionLoaded(engine: Engine, version: string): boolean {
  return loadedLibraries.has(librarySpec(engine, version))
}

// Build dynamic import at runtime so the bundler doesn't try to resolve the URL at build time.
const dynamicImport = new Function("u", "return import(u)") as (u: string) => Promise<unknown>

function moduleUrl(engine: Engine, version: string) {
  const v = encodeURIComponent(version)
  if (engine === "rust") {
    // The package's browser entry fetches its .wasm relative to import.meta.url and has no bare
    // imports, so it runs as-is from a CDN that serves the raw package files.
    return `https://cdn.jsdelivr.net/npm/${ENGINES.rust.packageName}@${v}/browser.mjs`
  }
  return `https://esm.sh/${ENGINES.js.packageName}@${v}`
}

// ── JS engine: @theguild/federation-composition ──────────────────────────────

type JsComposeServices = (
  services: { name: string; typeDefs: DocumentNode; url?: string }[],
) => {
  errors?: ReadonlyArray<unknown>
  supergraphSdl?: string
  publicSdl?: string
}

function wrapJsModule(mod: unknown, version: string): LoadedModule {
  const m = mod as {
    composeServices?: JsComposeServices
    compositionHasErrors?: (result: unknown) => boolean
  }
  const composeServices = m.composeServices
  if (typeof composeServices !== "function") {
    throw new Error(`${librarySpec("js", version)} did not expose composeServices`)
  }
  const hasErrors =
    typeof m.compositionHasErrors === "function"
      ? m.compositionHasErrors
      : (r: unknown) => {
          const errs = (r as { errors?: unknown[] })?.errors
          return Array.isArray(errs) && errs.length > 0
        }
  return {
    compose(services) {
      const result = composeServices(services.map(({ name, typeDefs }) => ({ name, typeDefs })))
      if (hasErrors(result)) {
        return {
          ok: false,
          errors: (result.errors ?? []).map((raw) => {
            const err = raw as GraphQLError & {
              extensions?: { code?: string; subgraph?: string }
            }
            return {
              subgraph: err.extensions?.subgraph,
              message: err.message,
              code: err.extensions?.code ?? "COMPOSITION_ERROR",
            }
          }),
        }
      }
      return {
        ok: true,
        supergraphSdl: result.supergraphSdl ?? "",
        publicSdl: result.publicSdl ?? "",
      }
    },
  }
}

// ── Rust engine: @graphql-hive/federation-composition-wasm ──────────────────

type WasmResult = {
  readonly supergraphSdl?: string
  readonly publicSdl?: string
  errors?: { message: string; code?: string | null }[]
  dispose(): void
}

type WasmComposeServices = (services: { name: string; sdl: string }[]) => WasmResult

function wrapWasmModule(mod: unknown, version: string): LoadedModule {
  const composeServices = (mod as { composeServices?: WasmComposeServices }).composeServices
  if (typeof composeServices !== "function") {
    throw new Error(`${librarySpec("rust", version)} did not expose composeServices`)
  }
  return {
    compose(services) {
      const result = composeServices(services.map(({ name, sdl }) => ({ name, sdl })))
      try {
        if (result.errors && result.errors.length > 0) {
          return {
            ok: false,
            errors: result.errors.map((err) => ({
              message: err.message,
              code: err.code ?? "COMPOSITION_ERROR",
            })),
          }
        }
        // Both SDLs are lazy getters reading from WebAssembly memory: read them before dispose().
        return {
          ok: true,
          supergraphSdl: result.supergraphSdl ?? "",
          publicSdl: result.publicSdl ?? "",
        }
      } finally {
        // WebAssembly memory never shrinks: free the result right away.
        result.dispose()
      }
    },
  }
}

export function loadComposition(engine: Engine, version: string): Promise<LoadedModule> {
  const key = librarySpec(engine, version)
  let cached = moduleCache.get(key)
  if (!cached) {
    cached = dynamicImport(moduleUrl(engine, version)).then((mod) => {
      const loaded = engine === "rust" ? wrapWasmModule(mod, version) : wrapJsModule(mod, version)
      loadedLibraries.add(key)
      return loaded
    })
    cached.catch(() => moduleCache.delete(key))
    moduleCache.set(key, cached)
  }
  return cached
}

export async function runComposition(
  inputs: CompositionInput[],
  engine: Engine,
  version: string,
): Promise<CompositionOutcome> {
  const enabled = inputs.filter((s) => s.sdl.trim().length > 0)
  if (enabled.length === 0) {
    return { status: "empty" }
  }

  // Parse subgraphs first so parse errors are attributed to their subgraph, and reported even
  // if the library is offline.
  const services: ParsedService[] = []
  const parseErrors: CompositionError[] = []
  for (const s of enabled) {
    try {
      services.push({ name: s.name || "unnamed", sdl: s.sdl, typeDefs: parse(s.sdl) })
    } catch (e) {
      const err = e as GraphQLError | Error
      parseErrors.push({ subgraph: s.name, message: err.message, code: "PARSE_ERROR" })
    }
  }
  if (parseErrors.length > 0) {
    return { status: "errors", errors: parseErrors, engine, version }
  }

  let mod: LoadedModule
  try {
    mod = await loadComposition(engine, version)
  } catch (e) {
    return {
      status: "library-error",
      engine,
      version,
      message: e instanceof Error ? e.message : String(e),
    }
  }

  try {
    const start = performance.now()
    const result = mod.compose(services)
    const durationMs = performance.now() - start
    if (!result.ok) {
      return { status: "errors", errors: result.errors, engine, version }
    }
    return {
      status: "success",
      supergraphSdl: result.supergraphSdl,
      publicSdl: result.publicSdl,
      subgraphCount: services.length,
      durationMs,
      engine,
      version,
    }
  } catch (e) {
    const err = e as Error & { code?: string }
    return {
      status: "errors",
      engine,
      version,
      errors: [
        {
          message: err.message ?? "Unknown composition failure",
          code: err.code ?? "INTERNAL_ERROR",
        },
      ],
    }
  }
}
