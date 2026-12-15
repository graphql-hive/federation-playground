"use client"

import { useEffect, useState } from "react"
import type { CompositionError, CompositionOutcome } from "@/lib/compose"
import { libraryLabel, type Comparison, type LibraryRef } from "@/lib/compare"
import { toHunks, type DiffLine } from "@/lib/diff"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription, EmptyMedia } from "@/components/ui/empty"
import { SdlEditor } from "@/components/sdl-editor"
import {
  Check,
  Copy,
  Download,
  AlertTriangle,
  Sparkles,
  Network,
  Loader2,
  Globe,
  ArrowUpRight,
  GitCompare,
  ArrowRight,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { ENGINES, librarySpec, type Engine } from "@/lib/engines"

type Props = {
  outcome: CompositionOutcome | null
  pending: boolean
  /** When set, this composition library is downloading. */
  switchingLibrary?: { engine: Engine; version: string } | null
  /** Set while comi paring against a second library: adds the Compare tab. */
  comparison?: CompareInfo | null
  /** Bumping it switches to the Compare tab. */
  compareFocus?: number
}

export type CompareInfo = {
  result: Comparison
  base: LibraryRef | null
  target: LibraryRef | null
}

type SdlTab = "supergraph" | "public" | "errors" | "compare"

export function CompositionResult({
  outcome,
  pending,
  switchingLibrary,
  comparison,
  compareFocus,
}: Props) {
  const [tab, setTab] = useState<SdlTab>(comparison ? "compare" : "supergraph")
  const [copied, setCopied] = useState(false)
  const comparing = !!comparison

  // If composition fails, jump to errors. When it recovers, jump back to supergraph.
  // The Compare tab is left alone: it shows both outcomes.
  useEffect(() => {
    if (!outcome || tab === "compare") return
    if (outcome.status === "errors") setTab("errors")
    else if (outcome.status === "success" && tab === "errors") setTab("supergraph")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outcome?.status])

  // Open the Compare tab when comparing starts or is asked for; leave it when comparing stops.
  useEffect(() => {
    if (comparing) setTab("compare")
    else setTab((t) => (t === "compare" ? "supergraph" : t))
  }, [comparing, compareFocus])

  const supergraph = outcome?.status === "success" ? outcome.supergraphSdl : ""
  const publicSdl = outcome?.status === "success" ? outcome.publicSdl : ""
  const errors = outcome?.status === "errors" ? outcome.errors : []

  const activeSdl = tab === "public" ? publicSdl : supergraph
  const activeFilename = tab === "public" ? "public.graphql" : "supergraph.graphql"
  const canCopy =
    outcome?.status === "success" &&
    tab !== "errors" &&
    tab !== "compare" &&
    activeSdl.length > 0 &&
    !switchingLibrary

  async function handleCopy() {
    if (!canCopy) return
    await navigator.clipboard.writeText(activeSdl)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  function handleDownload() {
    if (!canCopy) return
    const blob = new Blob([activeSdl], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = activeFilename
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2">
        <div className="flex items-center gap-2">
          <Network className="h-3.5 w-3.5 text-primary" aria-hidden />
          <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Composition result</h2>
          {outcome?.status === "success" && (
            <span
              className="hidden rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground lg:inline"
              title={`Composed by ${librarySpec(outcome.engine, outcome.version)}`}
            >
              {ENGINES[outcome.engine].label} · {formatDuration(outcome.durationMs)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleCopy}
            disabled={!canCopy}
            title={copied ? "Copied!" : "Copy SDL"}
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="sr-only">{copied ? "Copied" : "Copy"}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleDownload}
            disabled={!canCopy}
            title="Download SDL"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="sr-only">Download</span>
          </Button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as SdlTab)}
          className={cn(
            "flex h-full min-h-0 flex-col transition-[opacity,filter] duration-200",
            switchingLibrary && "pointer-events-none opacity-40 blur-[1px]",
          )}
          aria-busy={switchingLibrary ? true : undefined}
        >
          <div className="flex gap-0 border-b px-4">
            {(comparing
              ? (["supergraph", "public", "errors", "compare"] as SdlTab[])
              : (["supergraph", "public", "errors"] as SdlTab[])
            ).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "relative flex items-center gap-1.5 border-b-2 px-0 pb-2.5 pt-3 text-xs transition-colors",
                  "mr-5 last:mr-0 focus:outline-none",
                  tab === t
                    ? "border-primary font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {t === "supergraph" && <Sparkles className="h-3 w-3" aria-hidden />}
                {t === "public" && <Globe className="h-3 w-3" aria-hidden />}
                {t === "errors" && <AlertTriangle className="h-3 w-3" aria-hidden />}
                {t === "compare" && <GitCompare className="h-3 w-3" aria-hidden />}
                {t === "supergraph"
                  ? "Supergraph"
                  : t === "public"
                    ? "Public"
                    : t === "errors"
                      ? "Errors"
                      : "Compare"}
                {t === "compare" && comparison && hasDifference(comparison.result) && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-amber-500"
                    aria-label="differences found"
                  />
                )}
                {t === "errors" && errors.length > 0 && (
                  <span className="rounded bg-destructive/15 px-1 py-px font-mono text-[9px] font-semibold text-destructive">
                    {errors.length}
                  </span>
                )}
              </button>
            ))}
          </div>

          <TabsContent value="supergraph" className="m-0 min-h-0 flex-1 p-4">
            <SdlPane
              outcome={outcome}
              sdl={supergraph}
              emptyTitle="No subgraphs to compose"
              emptyDescription="Add a subgraph and start writing SDL to see the composed supergraph here."
              emptyIcon={<Sparkles className="h-5 w-5" />}
            />
          </TabsContent>

          <TabsContent value="public" className="m-0 min-h-0 flex-1 p-4">
            <SdlPane
              outcome={outcome}
              sdl={publicSdl}
              emptyTitle="No public schema yet"
              emptyDescription="Once composition succeeds, the federation-stripped, gateway-facing SDL will appear here."
              emptyIcon={<Globe className="h-5 w-5" />}
            />
          </TabsContent>

          <TabsContent value="errors" className="m-0 min-h-0 flex-1 overflow-auto p-4">
            {errors.length === 0 ? (
              <Empty className="h-full">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Check className="h-5 w-5" />
                  </EmptyMedia>
                  <EmptyTitle>No errors</EmptyTitle>
                  <EmptyDescription>
                    Your subgraphs compose cleanly into a valid supergraph.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ErrorList errors={errors} />
            )}
          </TabsContent>

          {comparison && (
            <TabsContent value="compare" className="m-0 min-h-0 flex-1 overflow-auto p-4">
              <ComparePane info={comparison} />
            </TabsContent>
          )}
        </Tabs>

        {switchingLibrary && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto absolute inset-0 z-10 flex items-center justify-center bg-background/70 backdrop-blur-sm"
          >
            <div className="flex max-w-sm flex-col items-center gap-3 rounded-lg border bg-card px-5 py-4 text-center shadow-lg">
              <div className="relative flex h-9 w-9 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-primary/15" />
                <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-primary/10">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <p className="text-sm font-medium text-foreground">Loading composition library</p>
                <p className="text-xs text-muted-foreground">
                  Fetching{" "}
                  <span className="font-mono text-foreground">
                    {librarySpec(switchingLibrary.engine, switchingLibrary.version)}
                  </span>{" "}
                  from {ENGINES[switchingLibrary.engine].cdnName}
                </p>
              </div>
              <p className="text-[10px] text-muted-foreground">
                The previous result stays visible until the new version finishes loading.
              </p>
            </div>
          </div>
        )}
      </div>
      {/* Hive federation promo */}
      <a
        href="https://the-guild.dev/graphql/hive/federation"
        target="_blank"
        rel="noreferrer noopener"
        className="group flex shrink-0 items-center justify-between border-t px-4 py-2 transition-colors hover:bg-accent/40"
      >
        <div className="flex items-center gap-2">
          <svg width="13" height="13" viewBox="0 0 28 28" fill="none" aria-hidden>
            <polygon points="14,2 25,8 25,20 14,26 3,20 3,8" fill="currentColor" className="text-primary" />
            <polygon points="14,7 20,10.5 20,17.5 14,21 8,17.5 8,10.5" fill="currentColor" className="text-primary-foreground opacity-30" />
            <polygon points="14,11 17,12.75 17,16.25 14,18 11,16.25 11,12.75" fill="currentColor" className="text-primary-foreground opacity-70" />
          </svg>
          <span className="text-[11px] text-muted-foreground transition-colors group-hover:text-foreground">
            Run federation at scale with{" "}
            <span className="font-medium text-foreground">GraphQL Hive</span>
          </span>
        </div>
        <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden />
      </a>
    </div>
  )
}

function SdlPane({
  outcome,
  sdl,
  emptyTitle,
  emptyDescription,
  emptyIcon,
}: {
  outcome: CompositionOutcome | null
  sdl: string
  emptyTitle: string
  emptyDescription: string
  emptyIcon: React.ReactNode
}) {
  if (!outcome || outcome.status === "empty") {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">{emptyIcon}</EmptyMedia>
          <EmptyTitle>{emptyTitle}</EmptyTitle>
          <EmptyDescription>{emptyDescription}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  if (outcome.status === "loading-library") {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Loader2 className="h-5 w-5 animate-spin" />
          </EmptyMedia>
          <EmptyTitle>Loading composition library</EmptyTitle>
          <EmptyDescription>
            Fetching{" "}
            <span className="font-mono text-foreground">
              {librarySpec(outcome.engine, outcome.version)}
            </span>{" "}
            from {ENGINES[outcome.engine].cdnName}...
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  if (outcome.status === "library-error") {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="text-destructive">
            <AlertTriangle className="h-5 w-5" />
          </EmptyMedia>
          <EmptyTitle>Failed to load library</EmptyTitle>
          <EmptyDescription>
            Could not load{" "}
            <span className="font-mono">
              {librarySpec(outcome.engine, outcome.version)}
            </span>
            : {outcome.message}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  if (outcome.status === "errors") {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="text-destructive">
            <AlertTriangle className="h-5 w-5" />
          </EmptyMedia>
          <EmptyTitle>Composition failed</EmptyTitle>
          <EmptyDescription>
            Switch to the Errors tab to inspect what went wrong.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="h-full min-h-0">
      <SdlEditor
        value={sdl}
        onChange={() => {
          /* read-only */
        }}
        readOnly
        maxHeight="100%"
      />
    </div>
  )
}



function ErrorList({
  errors,
  tone = "error",
}: {
  errors: CompositionError[]
  tone?: "error" | "resolved"
}) {
  return (
    <ul className="flex flex-col gap-2">
      {errors.map((err, i) => (
        <li
          key={i}
          className={cn(
            "relative flex items-start gap-3 overflow-hidden rounded-md border border-border bg-card py-3 pl-4 pr-3 before:absolute before:inset-y-0 before:left-0 before:w-0.5",
            tone === "error" ? "before:bg-destructive/70" : "before:bg-emerald-500/70 opacity-80",
          )}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {err.code && (
                <span
                  className={cn(
                    "rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide",
                    tone === "error" ? "text-destructive" : "text-emerald-600 line-through dark:text-emerald-400",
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

function hasDifference(c: Comparison) {
  return (
    c.verdict === "breaks" ||
    c.verdict === "fixes" ||
    c.verdict === "changes" ||
    c.verdict === "errors-change"
  )
}

function CompareHeading({ info }: { info: CompareInfo }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5 text-xs">
      <span className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono">
        {info.base ? libraryLabel(info.base) : "…"}
      </span>
      <ArrowRight className="h-3 w-3 text-muted-foreground" aria-hidden />
      <span className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono">
        {info.target ? libraryLabel(info.target) : "…"}
      </span>
    </div>
  )
}

function Section({
  title,
  badge,
  children,
}: {
  title: string
  badge?: React.ReactNode
  children: React.ReactNode
}) {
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

function ComparePane({ info }: { info: CompareInfo }) {
  const c = info.result
  const base = info.base ? libraryLabel(info.base) : "the base version"
  const target = info.target ? libraryLabel(info.target) : "the compared version"

  const message = (icon: React.ReactNode, title: string, description: React.ReactNode) => (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )

  switch (c.verdict) {
    case "pending":
      return message(
        <Loader2 className="h-5 w-5 animate-spin" />,
        "Comparing",
        <>Composing with {base} and {target}…</>,
      )
    case "empty":
      return message(
        <GitCompare className="h-5 w-5" />,
        "Nothing to compare",
        "Add a subgraph with SDL to compare the two versions.",
      )
    case "unavailable":
      return message(
        <AlertTriangle className="h-5 w-5 text-destructive" />,
        "Library failed to load",
        <>
          Could not load {c.side === "base" ? base : target}: {c.message}
        </>,
      )
    case "identical":
      return message(
        <Check className="h-5 w-5" />,
        c.bothFail ? "Same errors" : "Identical output",
        c.bothFail
          ? `Both versions reject these subgraphs with the same errors.`
          : `${base} and ${target} compose the same supergraph and public schema.`,
      )
    case "breaks":
      return (
        <div>
          <CompareHeading info={info} />
          <div className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            <p className="font-semibold">Composition breaks with {target}</p>
            <p className="mt-0.5 text-destructive/80">
              These subgraphs compose with {base} but fail with {target}.
            </p>
          </div>
          <Section title={`Errors with ${target}`}>
            <ErrorList errors={c.targetErrors} />
          </Section>
        </div>
      )
    case "fixes":
      return (
        <div>
          <CompareHeading info={info} />
          <div className="mb-4 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-400">
            <p className="font-semibold">Composes with {target}</p>
            <p className="mt-0.5 opacity-80">
              These subgraphs fail with {base} but compose with {target}.
            </p>
          </div>
          <Section title={`Errors with ${base}, gone with ${target}`}>
            <ErrorList errors={c.baseErrors} tone="resolved" />
          </Section>
        </div>
      )
    case "errors-change":
      return (
        <div>
          <CompareHeading info={info} />
          <div className="mb-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-400">
            <p className="font-semibold">Both versions fail, with different errors</p>
          </div>
          {c.onlyTarget.length > 0 && (
            <Section title={`New with ${target}`}>
              <ErrorList errors={c.onlyTarget} />
            </Section>
          )}
          {c.onlyBase.length > 0 && (
            <Section title={`Only with ${base}`}>
              <ErrorList errors={c.onlyBase} tone="resolved" />
            </Section>
          )}
          {c.common.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              {c.common.length} error{c.common.length === 1 ? "" : "s"} occur with both versions.
            </p>
          )}
        </div>
      )
    case "changes":
      return (
        <div>
          <CompareHeading info={info} />
          <div className="mb-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-400">
            <p className="font-semibold">Both compose, to different output</p>
            <p className="mt-0.5 opacity-80">
              Lines removed (−) are only in {base}'s output, lines added (+) only in {target}'s.
            </p>
          </div>
          <Section
            title="Public schema"
            badge={<DiffBadge added={c.publicSchema.added} removed={c.publicSchema.removed} />}
          >
            {c.publicSchema.added + c.publicSchema.removed === 0 ? (
              <p className="text-xs text-muted-foreground">Unchanged: clients see the same API.</p>
            ) : (
              <DiffView lines={c.publicSchema.lines} />
            )}
          </Section>
          <Section
            title="Supergraph"
            badge={<DiffBadge added={c.supergraph.added} removed={c.supergraph.removed} />}
          >
            {c.supergraph.added + c.supergraph.removed === 0 ? (
              <p className="text-xs text-muted-foreground">Unchanged.</p>
            ) : (
              <DiffView lines={c.supergraph.lines} />
            )}
          </Section>
        </div>
      )
  }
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

function formatDuration(ms: number) {
  if (ms < 1) return "<1 ms"
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}
