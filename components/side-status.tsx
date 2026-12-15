"use client"

import { CheckCircle2, Loader2, MinusCircle, XCircle } from "lucide-react"
import type { SideStatus } from "@/lib/compare"
import { cn } from "@/lib/utils"

/** "✓ composes" / "✗ 2 errors" for one side of a comparison. */
export function SideStatusBadge({
  status,
  className,
  iconOnly,
}: {
  status: SideStatus
  className?: string
  /** Only the icon, with the text as its accessible label. */
  iconOnly?: boolean
}) {
  const { icon: Icon, text, tone } = describe(status)
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium",
        tone === "ok" && "text-emerald-600 dark:text-emerald-400",
        tone === "bad" && "text-destructive",
        tone === "neutral" && "text-muted-foreground",
        className,
      )}
    >
      <Icon
        className={cn("h-3.5 w-3.5", Icon === Loader2 && "animate-spin")}
        aria-hidden={!iconOnly}
        aria-label={iconOnly ? text : undefined}
      />
      {!iconOnly && text}
    </span>
  )
}

function describe(status: SideStatus) {
  switch (status.state) {
    case "composes":
      return { icon: CheckCircle2, text: "composes", tone: "ok" as const }
    case "fails":
      return {
        icon: XCircle,
        text: `${status.errorCount} error${status.errorCount === 1 ? "" : "s"}`,
        tone: "bad" as const,
      }
    case "unavailable":
      return { icon: XCircle, text: "failed to load", tone: "bad" as const }
    case "empty":
      return { icon: MinusCircle, text: "nothing to compose", tone: "neutral" as const }
    case "loading":
      return { icon: Loader2, text: "composing…", tone: "neutral" as const }
  }
}
