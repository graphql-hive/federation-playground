"use client"

import type { ReactNode } from "react"
import { AlertTriangle, Check, GitCompare, Loader2 } from "lucide-react"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import type { CompositionError, CompositionOutcome } from "@/lib/compose"
import { libraryLabel, type Comparison, type LibraryRef, type SideStatus } from "@/lib/compare"
import { toHunks, type DiffLine } from "@/lib/diff"
import { cn } from "@/lib/utils"

/** Everything the result panel needs while comparing two libraries. */
export type CompareInfo = {
  result: Comparison
  base: LibraryRef | null
  target: LibraryRef | null
  baseStatus: SideStatus
  targetStatus: SideStatus
  /** The outcome of the library compared against (the base outcome is the panel's own). */
  targetOutcome: CompositionOutcome | null
}

export type ResultTab = "supergraph" | "public" | "errors"

/** The tab that shows what a comparison found. */
export function mostRelevantTab(c: Comparison): ResultTab | null {
  switch (c.verdict) {
    case "breaks":
    case "fixes":
    case "errors-change":
      return "errors"
    case "changes":
      return c.publicSchema.added + c.publicSchema.removed > 0 ? "public" : "supergraph"
    default:
      return null
  }
}

/** Whether a tab's output differs between the two libraries. */
export function tabDiffers(c: Comparison, tab: ResultTab): boolean {
  switch (c.verdict) {
    case "changes":
      if (tab === "supergraph") return c.supergraph.added + c.supergraph.removed > 0
      if (tab === "public") return c.publicSchema.added + c.publicSchema.removed > 0
      return false
    case "breaks":
    case "fixes":
      return true
    case "errors-change":
      return tab === "errors"
    default:
      return false
  }
}

function names(info: CompareInfo) {
  return {
    base: info.base ? libraryLabel(info.base) : "the base version",
    target: info.target ? libraryLabel(info.target) : "the compared version",
  }
}

function Message({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

function Notice({
  tone,
  title,
  children,
}: {
  tone: "ok" | "warn" | "bad"
  title: string
  children?: ReactNode
}) {
  return (
    <div
      className={cn(
        "mb-4 rounded-md border px-3 py-2.5 text-xs",
        tone === "ok" && "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
        tone === "warn" && "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
        tone === "bad" && "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      <p className="font-semibold">{title}</p>
      {children && <p className="mt-0.5 opacity-80">{children}</p>}
    </div>
  )
}

function Section({ title, badge, children }: { title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-5 last:mb-0">
      <h3 className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
        {title}
        {badge}
      </h3>
      {children}
    </section>
  )
}

/** Shared states of every diff view; null when the view has something of its own to show. */
function commonState(info: CompareInfo): ReactNode | null {
  const c = info.result
  const { base, target } = names(info)
  switch (c.verdict) {
    case "pending":
      return (
        <Message icon={<Loader2 className="h-5 w-5 animate-spin" />} title="Comparing">
          Composing with {base} and {target}…
        </Message>
      )
    case "empty":
      return (
        <Message icon={<GitCompare className="h-5 w-5" />} title="Nothing to compare">
          Add a subgraph with SDL to compare the two versions.
        </Message>
      )
    case "unavailable":
      return (
        <Message
          icon={<AlertTriangle className="h-5 w-5 text-destructive" />}
          title="Library failed to load"
        >
          Could not load {c.side === "base" ? base : target}: {c.message}
        </Message>
      )
    default:
      return null
  }
}

/** The supergraph or public schema of both libraries, as a diff. */
export function SdlDiffPane({ info, which }: { info: CompareInfo; which: "supergraph" | "public" }) {
  const common = commonState(info)
  if (common) return common
  const c = info.result
  const { base, target } = names(info)
  const thing = which === "public" ? "public schema" : "supergraph"

  switch (c.verdict) {
    case "identical":
      return c.bothFail ? (
        <Message icon={<AlertTriangle className="h-5 w-5" />} title="Neither version composes">
          Both fail with the same errors: see the Errors tab.
        </Message>
      ) : (
        <Message icon={<Check className="h-5 w-5" />} title={`Identical ${thing}`}>
          {base} and {target} compose the same {thing}.
        </Message>
      )
    case "breaks":
      return (
        <Message icon={<AlertTriangle className="h-5 w-5 text-destructive" />} title={`No ${thing} with ${target}`}>
          It composes with {base} but fails with {target}: see the Errors tab.
        </Message>
      )
    case "fixes":
      return (
        <Message icon={<Check className="h-5 w-5" />} title={`No ${thing} with ${base}`}>
          It fails with {base} but composes with {target}: see the Errors tab.
        </Message>
      )
    case "errors-change":
      return (
        <Message icon={<AlertTriangle className="h-5 w-5" />} title="Neither version composes">
          Both fail, with different errors: see the Errors tab.
        </Message>
      )
    case "changes": {
      const diff = which === "public" ? c.publicSchema : c.supergraph
      if (diff.added + diff.removed === 0) {
        return (
          <Message icon={<Check className="h-5 w-5" />} title={`Identical ${thing}`}>
            {which === "public"
              ? "Clients see the same API with both versions. Only the supergraph differs."
              : "Only the public schema differs."}
          </Message>
        )
      }
      return (
        <div>
          <Notice
            tone="warn"
            title={`The ${thing} differs`}
          >
            Lines marked − are only in {base}&apos;s output, lines marked + only in {target}&apos;s.
          </Notice>
          <Section title={thing} badge={<DiffBadge added={diff.added} removed={diff.removed} />}>
            <DiffView lines={diff.lines} />
          </Section>
        </div>
      )
    }
  }
  return null
}

/** The errors of both libraries: new, gone and shared ones. */
export function ErrorsDiffPane({ info }: { info: CompareInfo }) {
  const common = commonState(info)
  if (common) return common
  const c = info.result
  const { base, target } = names(info)

  switch (c.verdict) {
    case "identical":
    case "changes":
      if (c.verdict === "identical" && c.bothFail) {
        const errors = info.targetOutcome?.status === "errors" ? info.targetOutcome.errors : []
        return (
          <div>
            <Notice tone="warn" title="Same errors with both versions" />
            <ErrorList errors={errors} />
          </div>
        )
      }
      return (
        <Message icon={<Check className="h-5 w-5" />} title="No errors">
          Both {base} and {target} compose these subgraphs.
        </Message>
      )
    case "breaks":
      return (
        <div>
          <Notice tone="bad" title={`Composition breaks with ${target}`}>
            These subgraphs compose with {base} but fail with {target}.
          </Notice>
          <Section title={`New with ${target}`}>
            <ErrorList errors={c.targetErrors} />
          </Section>
        </div>
      )
    case "fixes":
      return (
        <div>
          <Notice tone="ok" title={`Composes with ${target}`}>
            These subgraphs fail with {base} but compose with {target}.
          </Notice>
          <Section title={`Gone with ${target}`}>
            <ErrorList errors={c.baseErrors} tone="resolved" />
          </Section>
        </div>
      )
    case "errors-change":
      return (
        <div>
          <Notice tone="warn" title="Both versions fail, with different errors" />
          {c.onlyTarget.length > 0 && (
            <Section title={`New with ${target}`}>
              <ErrorList errors={c.onlyTarget} />
            </Section>
          )}
          {c.onlyBase.length > 0 && (
            <Section title={`Gone with ${target}`}>
              <ErrorList errors={c.onlyBase} tone="resolved" />
            </Section>
          )}
          {c.common.length > 0 && (
            <Section title="With both versions">
              <ErrorList errors={c.common} tone="muted" />
            </Section>
          )}
        </div>
      )
  }
  return null
}

export function ErrorList({
  errors,
  tone = "error",
}: {
  errors: CompositionError[]
  tone?: "error" | "resolved" | "muted"
}) {
  return (
    <ul className="flex flex-col gap-2">
      {errors.map((err, i) => (
        <li
          key={i}
          className={cn(
            "relative flex items-start gap-3 overflow-hidden rounded-md border border-border bg-card py-3 pl-4 pr-3 before:absolute before:inset-y-0 before:left-0 before:w-0.5",
            tone === "error" && "before:bg-destructive/70",
            tone === "resolved" && "opacity-80 before:bg-emerald-500/70",
            tone === "muted" && "opacity-70 before:bg-muted-foreground/40",
          )}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {err.code && (
                <span
                  className={cn(
                    "rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide",
                    tone === "error" && "text-destructive",
                    tone === "resolved" && "text-emerald-600 line-through dark:text-emerald-400",
                    tone === "muted" && "text-muted-foreground",
                  )}
                >
                  {err.code}
                </span>
              )}
              {err.subgraph && (
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {err.subgraph}
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-foreground">{err.message}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

function DiffBadge({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="font-mono text-[10px] normal-case tracking-normal">
      <span className="text-emerald-600 dark:text-emerald-400">+{added}</span>{" "}
      <span className="text-destructive">−{removed}</span>
    </span>
  )
}

function DiffView({ lines }: { lines: DiffLine[] }) {
  const hunks = toHunks(lines)
  return (
    <div className="overflow-x-auto rounded-md border bg-card font-mono text-[11px] leading-[1.6]">
      {hunks.map((hunk, h) =>
        hunk.type === "collapsed" ? (
          <div
            key={h}
            className="border-y border-dashed bg-muted/40 px-3 py-0.5 text-[10px] text-muted-foreground first:border-t-0 last:border-b-0"
          >
            ⋯ {hunk.count} unchanged line{hunk.count === 1 ? "" : "s"}
          </div>
        ) : (
          <div key={h}>
            {hunk.lines.map((line, i) => (
              <div
                key={i}
                className={cn(
                  "flex whitespace-pre",
                  line.type === "add" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                  line.type === "del" && "bg-destructive/10 text-destructive",
                )}
              >
                <span className="w-6 shrink-0 select-none text-center opacity-60">
                  {line.type === "add" ? "+" : line.type === "del" ? "−" : " "}
                </span>
                <span className="pr-3">{line.text || " "}</span>
              </div>
            ))}
          </div>
        ),
      )}
    </div>
  )
}
