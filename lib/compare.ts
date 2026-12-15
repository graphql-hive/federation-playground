import type { CompositionError, CompositionOutcome } from "@/lib/compose"
import { diffLines, diffStats, type DiffLine } from "@/lib/diff"
import { ENGINES, type Engine } from "@/lib/engines"

/** A composition library: an engine at a version. */
export type LibraryRef = { engine: Engine; version: string }

export function sameLibrary(a: LibraryRef | null, b: LibraryRef | null) {
  return !!a && !!b && a.engine === b.engine && a.version === b.version
}

export function libraryLabel(lib: LibraryRef) {
  return `${ENGINES[lib.engine].label} v${lib.version}`
}

type SdlDiff = { lines: DiffLine[]; added: number; removed: number }

export type Comparison =
  /** One side is still loading or composing. */
  | { verdict: "pending" }
  /** Nothing to compose. */
  | { verdict: "empty" }
  /** A library could not be loaded. */
  | { verdict: "unavailable"; side: "base" | "target"; message: string }
  /** Same supergraph, or the same errors. */
  | { verdict: "identical"; bothFail: boolean }
  /** Composes with the base library, fails with the target. */
  | { verdict: "breaks"; targetErrors: CompositionError[] }
  /** Fails with the base library, composes with the target. */
  | { verdict: "fixes"; baseErrors: CompositionError[] }
  /** Both compose, to different SDL. */
  | { verdict: "changes"; supergraph: SdlDiff; publicSchema: SdlDiff }
  /** Both fail, with different errors. */
  | {
      verdict: "errors-change"
      onlyBase: CompositionError[]
      onlyTarget: CompositionError[]
      common: CompositionError[]
    }

function sdlDiff(a: string, b: string): SdlDiff {
  const lines = diffLines(a, b)
  return { lines, ...diffStats(lines) }
}

const errorKey = (e: CompositionError) => `${e.code ?? ""}\u0000${e.message}`

export function compareOutcomes(
  base: CompositionOutcome | null,
  target: CompositionOutcome | null,
): Comparison {
  if (!base || !target) return { verdict: "pending" }
  if (base.status === "empty" || target.status === "empty") return { verdict: "empty" }
  if (base.status === "loading-library" || target.status === "loading-library") {
    return { verdict: "pending" }
  }
  if (base.status === "library-error") {
    return { verdict: "unavailable", side: "base", message: base.message }
  }
  if (target.status === "library-error") {
    return { verdict: "unavailable", side: "target", message: target.message }
  }

  if (base.status === "success" && target.status === "success") {
    if (base.supergraphSdl === target.supergraphSdl && base.publicSdl === target.publicSdl) {
      return { verdict: "identical", bothFail: false }
    }
    return {
      verdict: "changes",
      supergraph: sdlDiff(base.supergraphSdl, target.supergraphSdl),
      publicSchema: sdlDiff(base.publicSdl, target.publicSdl),
    }
  }
  if (base.status === "success" && target.status === "errors") {
    return { verdict: "breaks", targetErrors: target.errors }
  }
  if (base.status === "errors" && target.status === "success") {
    return { verdict: "fixes", baseErrors: base.errors }
  }
  if (base.status === "errors" && target.status === "errors") {
    const baseKeys = new Set(base.errors.map(errorKey))
    const targetKeys = new Set(target.errors.map(errorKey))
    const onlyBase = base.errors.filter((e) => !targetKeys.has(errorKey(e)))
    const onlyTarget = target.errors.filter((e) => !baseKeys.has(errorKey(e)))
    if (onlyBase.length === 0 && onlyTarget.length === 0) {
      return { verdict: "identical", bothFail: true }
    }
    return {
      verdict: "errors-change",
      onlyBase,
      onlyTarget,
      common: base.errors.filter((e) => targetKeys.has(errorKey(e))),
    }
  }
  return { verdict: "pending" }
}

/** Short, user-facing summary of a comparison's verdict. */
export function verdictSummary(c: Comparison): {
  tone: "neutral" | "ok" | "warn" | "bad"
  title: string
} {
  switch (c.verdict) {
    case "pending":
      return { tone: "neutral", title: "Comparing…" }
    case "empty":
      return { tone: "neutral", title: "Nothing to compare" }
    case "unavailable":
      return { tone: "bad", title: "Library failed to load" }
    case "identical":
      return c.bothFail
        ? { tone: "neutral", title: "Same errors" }
        : { tone: "ok", title: "Identical output" }
    case "breaks":
      return {
        tone: "bad",
        title: `Breaks: ${c.targetErrors.length} error${c.targetErrors.length === 1 ? "" : "s"}`,
      }
    case "fixes":
      return { tone: "ok", title: "Composes (errors fixed)" }
    case "changes": {
      const publicChanged = c.publicSchema.added + c.publicSchema.removed > 0
      return {
        tone: "warn",
        title: publicChanged ? "Public schema changes" : "Supergraph changes",
      }
    }
    case "errors-change":
      return {
        tone: "warn",
        title: `Errors differ (+${c.onlyTarget.length} −${c.onlyBase.length})`,
      }
  }
}

/** How one side of a comparison fared on its own. */
export type SideStatus =
  | { state: "loading" }
  | { state: "empty" }
  | { state: "unavailable" }
  | { state: "composes" }
  | { state: "fails"; errorCount: number }

export function sideStatus(outcome: CompositionOutcome | null, current: boolean): SideStatus {
  if (!outcome || !current) return { state: "loading" }
  switch (outcome.status) {
    case "empty":
      return { state: "empty" }
    case "loading-library":
      return { state: "loading" }
    case "library-error":
      return { state: "unavailable" }
    case "success":
      return { state: "composes" }
    case "errors":
      return { state: "fails", errorCount: outcome.errors.length }
  }
}
