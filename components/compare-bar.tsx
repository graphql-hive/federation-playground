"use client"

import { ArrowLeftRight, ArrowRight, CheckCircle2, GitCompare, Loader2, X, XCircle, AlertTriangle, MinusCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { EngineSelect } from "@/components/engine-select"
import { VersionSelect } from "@/components/version-select"
import { SideStatusBadge } from "@/components/side-status"
import type { RegistryState } from "@/hooks/use-registry"
import {
  libraryLabel,
  verdictSummary,
  type Comparison,
  type LibraryRef,
  type SideStatus,
} from "@/lib/compare"
import { ENGINES, type Engine } from "@/lib/engines"
import { cn } from "@/lib/utils"

type Props = {
  base: LibraryRef | null
  target: { engine: Engine; version: string | null }
  targetRegistry: RegistryState
  /** The target library is downloading. */
  targetLoading: boolean
  comparison: Comparison
  baseStatus: SideStatus
  targetStatus: SideStatus
  onChangeTarget: (target: { engine: Engine; version: string | null }) => void
  onSwap: () => void
  onClose: () => void
  onShowDetails: () => void
}

const TONE_CLASSES = {
  neutral: "border-border bg-muted/40 text-muted-foreground",
  ok: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  warn: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  bad: "border-destructive/30 bg-destructive/10 text-destructive",
} as const

const BAR_CLASSES = {
  neutral: "bg-muted/30",
  ok: "bg-emerald-500/[0.04]",
  warn: "bg-amber-500/[0.06]",
  bad: "bg-destructive/[0.06]",
} as const

export function CompareBar({
  base,
  target,
  targetRegistry,
  targetLoading,
  comparison,
  baseStatus,
  targetStatus,
  onChangeTarget,
  onSwap,
  onClose,
  onShowDetails,
}: Props) {
  const summary = targetLoading ? verdictSummary({ verdict: "pending" }) : verdictSummary(comparison)
  const Icon =
    summary.tone === "ok"
      ? CheckCircle2
      : summary.tone === "bad"
        ? XCircle
        : summary.tone === "warn"
          ? AlertTriangle
          : comparison.verdict === "pending" || targetLoading
            ? Loader2
            : MinusCircle

  return (
    <div
      role="region"
      aria-label="Version comparison"
      className={cn(
        "flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 md:px-5",
        BAR_CLASSES[summary.tone],
      )}
    >
      <div className="flex items-center gap-2 text-xs font-medium">
        <GitCompare className="h-3.5 w-3.5 text-primary" aria-hidden />
        <span className="text-muted-foreground">Comparing</span>
        <span className="flex min-w-0 items-center gap-2 rounded-md border bg-background px-2 py-1">
          <span
            className="max-w-[14rem] truncate font-mono text-[11px]"
            title={base ? libraryLabel(base) : undefined}
          >
            {base ? libraryLabel(base) : "…"}
          </span>
          <SideStatusBadge status={baseStatus} className="shrink-0" />
        </span>
        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      </div>

      <div className="flex items-center gap-1">
        <EngineSelect
          value={target.engine}
          onChange={(engine) => {
            if (engine !== target.engine) onChangeTarget({ engine, version: null })
          }}
        />
        <VersionSelect
          packageName={ENGINES[target.engine].packageName}
          value={target.version}
          latest={targetRegistry.latest}
          versions={targetRegistry.versions}
          loading={targetRegistry.loading}
          error={targetRegistry.error}
          switchingTo={targetLoading ? target.version : null}
          onChange={(version) => onChangeTarget({ engine: target.engine, version })}
          onRetry={targetRegistry.reload}
        />
        <SideStatusBadge status={targetStatus} className="ml-1.5" />
      </div>

      <button
        type="button"
        onClick={onShowDetails}
        className={cn(
          "flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors hover:brightness-110",
          TONE_CLASSES[summary.tone],
        )}
        title="Show the comparison in the result panel"
      >
        <Icon
          className={cn("h-3.5 w-3.5", Icon === Loader2 && "animate-spin")}
          aria-hidden
        />
        {summary.title}
      </button>

      <div className="ml-auto flex items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onSwap}
          disabled={!target.version}
          className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
          title="Swap the two versions"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">Swap</span>
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
          title="Stop comparing"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
          <span className="sr-only">Stop comparing</span>
        </Button>
      </div>
    </div>
  )
}
