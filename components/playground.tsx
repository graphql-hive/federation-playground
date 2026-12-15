"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import {
  Code2,
  GitBranch,
  GitCompare,
  LayoutList,
  Network,
  ClipboardPaste,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
} from "lucide-react"
import { ThemeToggle } from "@/components/theme-toggle"
import { SdlEditor } from "@/components/sdl-editor"
import { SubgraphItem } from "@/components/subgraph-item"
import { CompositionResult } from "@/components/composition-result"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { toast } from "@/hooks/use-toast"
import {
  type Subgraph,
  getAllSubgraphs,
  putSubgraph,
  deleteSubgraph,
  clearSubgraphs,
  newId,
  getSetting,
  setSetting,
} from "@/lib/db"
import {
  runComposition,
  loadComposition,
  isVersionLoaded,
  type CompositionInput,
  type CompositionOutcome,
} from "@/lib/compose"
import { parse as parseGraphQL } from "graphql"
import { useRegistry } from "@/hooks/use-registry"
import { CompareBar } from "@/components/compare-bar"
import { compareOutcomes, libraryLabel, sideStatus, type LibraryRef } from "@/lib/compare"
import { VersionSelect } from "@/components/version-select"
import { EngineSelect } from "@/components/engine-select"
import {
  DEFAULT_ENGINE,
  ENGINES,
  isEngine,
  versionSettingKey,
  type Engine,
} from "@/lib/engines"
import { parseImportedServices } from "@/lib/import-services"
import { cn } from "@/lib/utils"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Spinner } from "@/components/ui/spinner"
import {
  createSharePayload,
  createShareUrl,
  readSharePayloadFromHash,
  type SharePayload,
} from "@/lib/share"

const SEED_SUBGRAPHS: Omit<Subgraph, "id" | "order" | "updatedAt">[] = [
  {
    name: "users",
    enabled: true,
    sdl: `extend schema
  @link(url: "https://specs.apollo.dev/federation/v2.3", import: ["@key"])

type User @key(fields: "id") {
  id: ID!
  name: String!
}

type Query {
  users: [User]
}
`,
  },
  {
    name: "comments",
    enabled: true,
    sdl: `extend schema
  @link(
    url: "https://specs.apollo.dev/federation/v2.3"
    import: ["@key", "@external"]
  )

extend type User @key(fields: "id") {
  id: ID! @external
  comments: [Comment]
}

type Comment {
  id: ID!
  text: String!
  author: User!
}
`,
  },
]

function createSeedSubgraphs(): Subgraph[] {
  const now = Date.now()
  return SEED_SUBGRAPHS.map((subgraph, index) => ({
    ...subgraph,
    id: newId(),
    order: index,
    updatedAt: now,
  }))
}

function createImportedSubgraphs(payload: SharePayload): Subgraph[] {
  const now = Date.now()
  return payload.subgraphs.map((subgraph, index) => ({
    id: newId(),
    name: subgraph.name,
    sdl: subgraph.sdl,
    enabled: true,
    order: index,
    updatedAt: now,
  }))
}

function getSelectedIdForImport(subgraphs: Subgraph[], selectedIndex: number | null): string | null {
  if (subgraphs.length === 0) {
    return null
  }

  if (selectedIndex !== null) {
    return subgraphs[selectedIndex]?.id ?? subgraphs[0]?.id ?? null
  }

  return subgraphs[0]?.id ?? null
}

export function Playground() {
  const [hydrated, setHydrated] = useState(false)
  const [subgraphs, setSubgraphs] = useState<Subgraph[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<CompositionOutcome | null>(null)
  const [, startTransition] = useTransition()
  const [pending, setPending] = useState(false)
  // Mobile tab: which panel is visible on small screens
  const [mobileTab, setMobileTab] = useState<"subgraphs" | "editor" | "result">("subgraphs")

  // Composition engine and the selected library version of each engine
  const [engine, setEngine] = useState<Engine>(DEFAULT_ENGINE)
  const [versionByEngine, setVersionByEngine] = useState<Record<Engine, string | null>>({
    js: null,
    rust: null,
  })
  const version = versionByEngine[engine]
  const setVersion = useCallback(
    (next: string | null) => setVersionByEngine((prev) => ({ ...prev, [engine]: next })),
    [engine],
  )
  const registry = useRegistry(engine)

  // Optional second library to compare the composition against. `version` is null until the
  // registry tells us the engine's latest version.
  const [compareTarget, setCompareTarget] = useState<{
    engine: Engine
    version: string | null
  } | null>(null)
  const targetRegistry = useRegistry(compareTarget?.engine ?? engine)
  const [compareOutcome, setCompareOutcome] = useState<CompositionOutcome | null>(null)
  // Inputs each outcome was composed from: only outcomes of the same inputs are compared.
  const [outcomeInputs, setOutcomeInputs] = useState<CompositionInput[] | null>(null)
  const [compareInputs, setCompareInputs] = useState<CompositionInput[] | null>(null)
  // Bumped to bring the Compare tab to the front.
  const [compareFocus, setCompareFocus] = useState(0)
  // Tracks the library currently being downloaded (only set when the requested
  // engine/version isn't already in the runtime module cache).
  const [switchingLibrary, setSwitchingLibrary] = useState<{
    engine: Engine
    version: string
  } | null>(null)
  const [pendingImport, setPendingImport] = useState<SharePayload | null>(null)
  const [importDialogOpen, setImportDialogOpen] = useState(false)

  const applyImportedState = useCallback(async (payload: SharePayload) => {
    const importedSubgraphs = createImportedSubgraphs(payload)
    await clearSubgraphs()
    await Promise.all(importedSubgraphs.map(putSubgraph))

    setSubgraphs(importedSubgraphs)
    setSelectedId(getSelectedIdForImport(importedSubgraphs, payload.selectedIndex))
    const importedEngine = payload.compositionEngine ?? "js"
    setEngine(importedEngine)
    setVersionByEngine((prev) => ({ ...prev, [importedEngine]: payload.compositionVersion }))
    await setSetting("engine", importedEngine)
    await setSetting(versionSettingKey(importedEngine), payload.compositionVersion)
    const importedCompare = payload.compareWith ?? null
    setCompareTarget(importedCompare)
    await setSetting("compare", importedCompare)

    setPendingImport(null)
  }, [])

  // Hydrate from IndexedDB
  useEffect(() => {
    let mounted = true
      ; (async () => {
        try {
          let all = await getAllSubgraphs()
          const hadStoredSubgraphs = all.length > 0
          const { payload: sharedPayload, error: sharedPayloadError } = readSharePayloadFromHash(
            window.location.hash,
          )
          if (sharedPayloadError && mounted) {
            toast({
              variant: "destructive",
              title: "Invalid shared link",
              description: sharedPayloadError,
            })
          }

          // Load persisted engine and version preferences
          const persistedEngine = await getSetting<string>("engine")
          const persistedCompare = await getSetting<LibraryRef | null>("compare")
          const persistedVersions: Record<Engine, string | null> = {
            js: (await getSetting<string>(versionSettingKey("js"))) ?? null,
            rust: (await getSetting<string>(versionSettingKey("rust"))) ?? null,
          }
          if (!mounted) return
          const restorePreferences = () => {
            if (isEngine(persistedEngine)) setEngine(persistedEngine)
            if (persistedCompare && isEngine(persistedCompare.engine)) {
              setCompareTarget(persistedCompare)
            }
            setVersionByEngine((prev) => ({
              js: persistedVersions.js ?? prev.js,
              rust: persistedVersions.rust ?? prev.rust,
            }))
          }

          if (sharedPayload) {
            if (hadStoredSubgraphs) {
              setSubgraphs(all)
              setSelectedId(all[0]?.id ?? null)
              restorePreferences()
              setPendingImport(sharedPayload)
              setImportDialogOpen(true)
            } else {
              await applyImportedState(sharedPayload)
            }
          } else {
            if (all.length === 0) {
              const seeded = createSeedSubgraphs()
              await Promise.all(seeded.map(putSubgraph))
              all = seeded
            }
            setSubgraphs(all)
            setSelectedId(all[0]?.id ?? null)
            restorePreferences()
          }
        } finally {
          if (mounted) setHydrated(true)
        }
      })()
    return () => {
      mounted = false
    }
  }, [applyImportedState])

  // Default each engine to its latest version until one is picked
  useEffect(() => {
    const latest = registry.latest
    if (!latest) return
    setVersionByEngine((prev) => (prev[engine] ? prev : { ...prev, [engine]: latest }))
  }, [engine, registry.latest])
  // targetRegistry.latest is only ever the latest of the target's current engine.
  const targetNeedsVersion = !!compareTarget && !compareTarget.version
  useEffect(() => {
    const latest = targetRegistry.latest
    if (!latest || !targetNeedsVersion) return
    setCompareTarget((prev) => (prev && !prev.version ? { ...prev, version: latest } : prev))
  }, [targetRegistry.latest, targetNeedsVersion])

  // Persist engine and version when they change
  useEffect(() => {
    if (!hydrated) return
    void setSetting("engine", engine)
  }, [hydrated, engine])
  useEffect(() => {
    if (!hydrated || !version) return
    void setSetting(versionSettingKey(engine), version)
  }, [hydrated, engine, version])
  useEffect(() => {
    if (!hydrated) return
    if (compareTarget && !compareTarget.version) return
    void setSetting("compare", compareTarget)
  }, [hydrated, compareTarget])

  // Pre-warm the dynamic loader and track switching state when a new version
  // is selected that isn't yet in the cache.
  useEffect(() => {
    if (!version) {
      setSwitchingLibrary(null)
      return
    }
    if (isVersionLoaded(engine, version)) {
      setSwitchingLibrary(null)
      return
    }
    const library = { engine, version }
    setSwitchingLibrary(library)
    let cancelled = false
    loadComposition(engine, version)
      .catch(() => {
        /* surfaced via library-error outcome from runComposition */
      })
      .finally(() => {
        if (cancelled) return
        // Only clear if we're still pointing at this version (otherwise a
        // newer switch is in flight and will manage its own state).
        setSwitchingLibrary((curr) => (curr === library ? null : curr))
      })
    return () => {
      cancelled = true
    }
  }, [engine, version])

  // Debounced inputs for composition
  const compositionInputs = useMemo(
    () => subgraphs.map((s) => ({ name: s.name, sdl: s.sdl })),
    [subgraphs],
  )
  const debouncedInputs = useDebouncedValue(compositionInputs, 350)

  // Mark pending while inputs differ from debounced
  useEffect(() => {
    const same =
      compositionInputs.length === debouncedInputs.length &&
      compositionInputs.every(
        (s, i) =>
          s.name === debouncedInputs[i]?.name && s.sdl === debouncedInputs[i]?.sdl,
      )
    setPending(!same)
  }, [compositionInputs, debouncedInputs])

  // Run composition off the render path. We deliberately do NOT clobber the
  // previous outcome when version changes — the result panel keeps showing
  // the last successful result (dimmed under an overlay) until the new
  // composition resolves. The first-ever run shows a "loading library" state
  // because there is no previous outcome.
  useEffect(() => {
    if (!hydrated || !version) return
    let cancelled = false
    setOutcome((prev) => prev ?? { status: "loading-library", engine, version })
    startTransition(() => {
      runComposition(debouncedInputs, engine, version).then((result) => {
        if (cancelled) return
        setOutcome(result)
        setOutcomeInputs(debouncedInputs)
      })
    })
    return () => {
      cancelled = true
    }
  }, [debouncedInputs, hydrated, engine, version])

  // Compose the same inputs with the library being compared against.
  const compareEngine = compareTarget?.engine ?? null
  const compareVersion = compareTarget?.version ?? null
  useEffect(() => {
    if (!hydrated || !compareEngine || !compareVersion) return
    let cancelled = false
    runComposition(debouncedInputs, compareEngine, compareVersion).then((result) => {
      if (cancelled) return
      setCompareOutcome(result)
      setCompareInputs(debouncedInputs)
    })
    return () => {
      cancelled = true
    }
  }, [debouncedInputs, hydrated, compareEngine, compareVersion])

  const baseLibrary: LibraryRef | null = useMemo(
    () => (version ? { engine, version } : null),
    [engine, version],
  )
  const targetLibrary: LibraryRef | null = useMemo(
    () =>
      compareEngine && compareVersion ? { engine: compareEngine, version: compareVersion } : null,
    [compareEngine, compareVersion],
  )

  // An outcome of the given library (an empty outcome belongs to any library).
  const isOutcomeOf = (o: CompositionOutcome | null, lib: LibraryRef | null) =>
    !!o &&
    (o.status === "empty" || (!!lib && o.engine === lib.engine && o.version === lib.version))

  // Only compare outcomes of the current inputs and the currently selected libraries.
  const comparison = useMemo(() => {
    if (!compareTarget) return null
    // Right after loading, the debounced inputs are still empty while the subgraphs are not:
    // that is not "nothing to compose" yet.
    const settling = debouncedInputs.length === 0 && compositionInputs.length > 0
    const baseCurrent =
      !settling && outcomeInputs === debouncedInputs && isOutcomeOf(outcome, baseLibrary)
    const targetCurrent =
      !settling && compareInputs === debouncedInputs && isOutcomeOf(compareOutcome, targetLibrary)
    return {
      result:
        baseCurrent && targetCurrent
          ? compareOutcomes(outcome, compareOutcome)
          : ({ verdict: "pending" } as const),
      base: baseLibrary,
      target: targetLibrary,
      baseStatus: sideStatus(outcome, baseCurrent),
      targetStatus: sideStatus(compareOutcome, targetCurrent),
      targetOutcome: targetCurrent ? compareOutcome : null,
    }
  }, [
    compareTarget,
    outcome,
    compareOutcome,
    outcomeInputs,
    compareInputs,
    debouncedInputs,
    compositionInputs,
    baseLibrary,
    targetLibrary,
  ])
  const targetLoading = !!targetLibrary && !isOutcomeOf(compareOutcome, targetLibrary)

  const startComparing = useCallback(() => {
    // Default: the latest stable version, or the stable one before it when already on latest.
    const stable = registry.versions.filter((v) => !v.isPrerelease).map((v) => v.version)
    let targetVersion: string | null = registry.latest
    if (version && version === registry.latest) {
      const idx = stable.indexOf(version)
      targetVersion = stable[idx + 1] ?? null
    }
    setCompareTarget({ engine, version: targetVersion })
    setMobileTab("result")
  }, [engine, version, registry.latest, registry.versions])

  const swapComparison = useCallback(() => {
    if (!compareTarget?.version || !version) return
    const previousBase = { engine, version }
    setEngine(compareTarget.engine)
    setVersionByEngine((prev) => ({ ...prev, [compareTarget.engine]: compareTarget.version }))
    setCompareTarget(previousBase)
  }, [compareTarget, engine, version])

  const selected = subgraphs.find((s) => s.id === selectedId) ?? null

  const updateSubgraph = useCallback(
    (id: string, patch: Partial<Subgraph>) => {
      setSubgraphs((prev) => {
        const next = prev.map((s) =>
          s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s,
        )
        const updated = next.find((s) => s.id === id)
        if (updated) {
          // fire-and-forget persist
          void putSubgraph(updated)
        }
        return next
      })
    },
    [],
  )

  const handleAdd = useCallback(() => {
    const id = newId()
    const order = subgraphs.length
    const baseName = `subgraph-${order + 1}`
    const sg: Subgraph = {
      id,
      name: baseName,
      sdl: `extend schema
  @link(url: "https://specs.apollo.dev/federation/v2.3", import: ["@key"])

type Query {
  hello: String
}
`,
      enabled: true,
      order,
      updatedAt: Date.now(),
    }
    setSubgraphs((prev) => [...prev, sg])
    setSelectedId(id)
    void putSubgraph(sg)
  }, [subgraphs.length])

  const handleImportFromClipboard = useCallback(async () => {
    try {
      const services = parseImportedServices(await navigator.clipboard.readText())
      const now = Date.now()
      const importedSubgraphs = services.map((service, index): Subgraph => ({
        id: newId(),
        name: service.name.trim(),
        sdl: service.sdl,
        enabled: true,
        order: subgraphs.length + index,
        updatedAt: now,
      }))

      await Promise.all(importedSubgraphs.map(putSubgraph))
      setSubgraphs((current) => [...current, ...importedSubgraphs])
      setSelectedId(importedSubgraphs[0]?.id ?? null)
      toast({
        title: "Services imported",
        description: `${importedSubgraphs.length} ${importedSubgraphs.length === 1 ? "service" : "services"} added from the clipboard.`,
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Could not import services",
        description: error instanceof Error ? error.message : "Unable to read the clipboard",
      })
    }
  }, [subgraphs.length])

  const handleDelete = useCallback(
    (id: string) => {
      setSubgraphs((prev) => {
        const next = prev.filter((s) => s.id !== id).map((s, i) => ({ ...s, order: i }))
        // persist new order
        next.forEach((s) => void putSubgraph(s))
        return next
      })
      if (selectedId === id) {
        setSelectedId((curr) => {
          const remaining = subgraphs.filter((s) => s.id !== id)
          return remaining[0]?.id ?? null
        })
      }
      void deleteSubgraph(id)
    },
    [selectedId, subgraphs],
  )

  const handleClearAll = useCallback(async () => {
    await clearSubgraphs()
    setSubgraphs([])
    setSelectedId(null)
  }, [])

  const handleCopyLink = useCallback(async () => {
    try {
      const compareWith = targetLibrary
      const payload = createSharePayload({ subgraphs, selectedId, engine, version, compareWith })
      const shareUrl = createShareUrl(window.location.href, payload)
      await navigator.clipboard.writeText(shareUrl)
      toast({
        title: "Link copied",
        description:
          compareWith && baseLibrary
            ? `The link opens the comparison of ${libraryLabel(baseLibrary)} against ${libraryLabel(compareWith)}.`
            : "Shareable playground URL copied to your clipboard.",
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Could not copy link",
        description: error instanceof Error ? error.message : "Unknown copy error",
      })
    }
  }, [selectedId, subgraphs, engine, version, baseLibrary, targetLibrary])

  const handleConfirmImport = useCallback(() => {
    if (!pendingImport) {
      return
    }

    setImportDialogOpen(false)
    void applyImportedState(pendingImport)
      .then(() => {
        toast({
          title: "Shared playground imported",
          description: "The shared playground replaced the local subgraphs in this browser.",
        })
      })
      .catch((error) => {
        toast({
          variant: "destructive",
          title: "Import failed",
          description: error instanceof Error ? error.message : "Unknown import error",
        })
      })
  }, [applyImportedState, pendingImport])

  // Per-subgraph status (parse error?)
  const perSubgraphStatus = useMemo(() => {
    const map = new Map<string, "ok" | "error" | "idle">()
    for (const s of subgraphs) {
      if (!s.sdl.trim()) {
        map.set(s.id, "idle")
        continue
      }
      try {
        parseGraphQL(s.sdl)
        map.set(s.id, "ok")
      } catch {
        map.set(s.id, "error")
      }
    }
    return map
  }, [subgraphs])

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-background">
      <AlertDialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import shared playground?</AlertDialogTitle>
            <AlertDialogDescription>
              This link contains a shared playground. Importing it will replace the
              subgraphs saved in this browser.
              {pendingImport?.compareWith && pendingImport.compositionVersion && (
                <>
                  {" "}
                  It compares{" "}
                  <span className="font-mono text-foreground">
                    {libraryLabel({
                      engine: pendingImport.compositionEngine ?? "js",
                      version: pendingImport.compositionVersion,
                    })}
                  </span>{" "}
                  against{" "}
                  <span className="font-mono text-foreground">
                    {libraryLabel(pendingImport.compareWith)}
                  </span>
                  .
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmImport}>Import</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b bg-background px-4 md:px-5">
        <div className="flex items-center gap-2.5">
          {/* Hive hexagon logo */}
          <a
            href="https://the-guild.dev/graphql/hive/federation"
            target="_blank"
            rel="noreferrer noopener"
            aria-label="GraphQL Hive"
            className="shrink-0"
          >
            <svg width="22" height="22" viewBox="0 0 28 28" fill="none" aria-hidden>
              <polygon points="14,2 25,8 25,20 14,26 3,20 3,8" fill="currentColor" className="text-primary" />
              <polygon points="14,7 20,10.5 20,17.5 14,21 8,17.5 8,10.5" fill="currentColor" className="text-primary-foreground opacity-30" />
              <polygon points="14,11 17,12.75 17,16.25 14,18 11,16.25 11,12.75" fill="currentColor" className="text-primary-foreground opacity-70" />
            </svg>
          </a>
          <div>
            <h1 className="text-sm font-semibold leading-none tracking-tight">Federation Playground</h1>
            <p className="mt-0.5 hidden text-[11px] leading-none text-muted-foreground sm:block">
              Compose subgraphs &amp; validate SDL in real time
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleCopyLink()}
            className="hidden h-8 gap-1.5 px-2.5 sm:inline-flex"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share
          </Button>
          <EngineSelect value={engine} onChange={setEngine} />
          <VersionSelect
            packageName={ENGINES[engine].packageName}
            value={version}
            latest={registry.latest}
            versions={registry.versions}
            loading={registry.loading}
            error={registry.error}
            switchingTo={switchingLibrary?.engine === engine ? switchingLibrary.version : null}
            onChange={setVersion}
            onRetry={registry.reload}
          />
          <Button
            type="button"
            variant={compareTarget ? "secondary" : "ghost"}
            size="sm"
            onClick={() => (compareTarget ? setCompareTarget(null) : startComparing())}
            className="h-8 gap-1.5 px-2.5 text-xs"
            title={
              compareTarget
                ? "Stop comparing"
                : "Compare against another version and see what would break"
            }
            aria-pressed={!!compareTarget}
          >
            <GitCompare className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Compare</span>
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                disabled={subgraphs.length === 0}
                title="Reset playground"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="sr-only">Reset</span>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reset playground?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete all of your subgraphs from this browser. This
                  action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleClearAll}>Reset</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => void handleCopyLink()}
            className="h-8 w-8 text-muted-foreground hover:text-foreground sm:hidden"
            title="Share"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span className="sr-only">Share</span>
          </Button>
          <ThemeToggle />
        </div>
      </header>

      {hydrated && compareTarget && comparison && (
        <CompareBar
          base={baseLibrary}
          target={compareTarget}
          targetRegistry={targetRegistry}
          targetLoading={targetLoading}
          comparison={comparison.result}
          baseStatus={comparison.baseStatus}
          targetStatus={comparison.targetStatus}
          onChangeTarget={setCompareTarget}
          onSwap={swapComparison}
          onClose={() => setCompareTarget(null)}
          onShowDetails={() => {
            setCompareFocus((n) => n + 1)
            setMobileTab("result")
          }}
        />
      )}

      {!hydrated ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="text-muted-foreground" />
        </div>
      ) : (
        <>
          {/* ── Desktop: 3-column resizable layout ── */}
          <ResizablePanelGroup direction="horizontal" className="hidden flex-1 md:flex">
            <ResizablePanel defaultSize={20} minSize={15} maxSize={32} className="bg-sidebar">
              <SubgraphSidebar
                subgraphs={subgraphs}
                selectedId={selectedId}
                statuses={perSubgraphStatus}
                onSelect={setSelectedId}
                onAdd={handleAdd}
                onImport={() => void handleImportFromClipboard()}
                onDelete={handleDelete}
                engine={engine}
              />
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel defaultSize={45} minSize={25}>
              <SubgraphEditor
                subgraph={selected}
                onChange={(patch) => selected && updateSubgraph(selected.id, patch)}
                onDelete={() => selected && handleDelete(selected.id)}
                onAdd={handleAdd}
              />
            </ResizablePanel>

            <ResizableHandle withHandle />

            <ResizablePanel defaultSize={35} minSize={25}>
              <CompositionResult
                outcome={outcome}
                pending={pending}
                switchingLibrary={switchingLibrary}
                comparison={comparison}
                compareFocus={compareFocus}
              />
            </ResizablePanel>
          </ResizablePanelGroup>

          {/* ── Mobile: full-screen panels + bottom tab bar ── */}
          <div className="flex flex-1 flex-col overflow-hidden md:hidden">
            {/* Active panel */}
            <div className="min-h-0 flex-1 overflow-hidden">
              {mobileTab === "subgraphs" && (
                <SubgraphSidebar
                  subgraphs={subgraphs}
                  selectedId={selectedId}
                  statuses={perSubgraphStatus}
                  onSelect={(id) => { setSelectedId(id); setMobileTab("editor") }}
                  onAdd={() => { handleAdd(); setMobileTab("editor") }}
                  onImport={() => void handleImportFromClipboard()}
                  onDelete={handleDelete}
                  engine={engine}
                />
              )}
              {mobileTab === "editor" && (
                <SubgraphEditor
                  subgraph={selected}
                  onChange={(patch) => selected && updateSubgraph(selected.id, patch)}
                  onDelete={() => { selected && handleDelete(selected.id); setMobileTab("subgraphs") }}
                  onAdd={() => { handleAdd(); setMobileTab("editor") }}
                />
              )}
              {mobileTab === "result" && (
                <CompositionResult
                  outcome={outcome}
                  pending={pending}
                  switchingLibrary={switchingLibrary}
                  comparison={comparison}
                  compareFocus={compareFocus}
                />
              )}
            </div>

            {/* Bottom tab bar */}
            <nav
              className="flex shrink-0 border-t bg-background"
              aria-label="Mobile navigation"
            >
              {(
                [
                  { id: "subgraphs", label: "Subgraphs", Icon: LayoutList },
                  { id: "editor",    label: "Editor",    Icon: Code2 },
                  { id: "result",    label: "Result",    Icon: Network },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMobileTab(id)}
                  aria-current={mobileTab === id ? "page" : undefined}
                  className={cn(
                    "flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium transition-colors",
                    mobileTab === id
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="h-4.5 w-4.5 h-[18px] w-[18px]" aria-hidden />
                  {label}
                  {id === "result" && pending && (
                    <span className="absolute mt-0.5 h-1 w-1 rounded-full bg-primary" aria-hidden />
                  )}
                </button>
              ))}
            </nav>
          </div>
        </>
      )}
    </div>
  )
}

function SubgraphSidebar({
  subgraphs,
  selectedId,
  statuses,
  onSelect,
  onAdd,
  onImport,
  onDelete,
  engine,
}: {
  subgraphs: Subgraph[]
  selectedId: string | null
  statuses: Map<string, "ok" | "error" | "idle">
  onSelect: (id: string) => void
  onAdd: () => void
  onImport: () => void
  onDelete: (id: string) => void
  engine: Engine
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Subgraphs</h2>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onImport}
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            title="Import services from clipboard"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span className="sr-only">Import services from clipboard</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onAdd}
            className="h-7 gap-1 px-2 text-xs"
          >
            <Plus className="h-3 w-3" />
            Add
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {subgraphs.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            <p className="text-sm font-medium text-foreground">No subgraphs yet</p>
            <p className="text-xs text-muted-foreground text-pretty">
              Add a subgraph to get started. Your work is saved locally in IndexedDB.
            </p>
            <Button size="sm" variant="outline" onClick={onAdd} className="mt-1 gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              New subgraph
            </Button>
          </div>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {subgraphs.map((sg) => (
              <li key={sg.id}>
                <SubgraphItem
                  subgraph={sg}
                  active={sg.id === selectedId}
                  status={statuses.get(sg.id) ?? "idle"}
                  onSelect={() => onSelect(sg.id)}
                  onDelete={() => onDelete(sg.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="border-t px-4 py-3">
        <a
          href="https://the-guild.dev/graphql/hive/federation"
          target="_blank"
          rel="noreferrer noopener"
          className="mb-2 flex items-center gap-2 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <svg width="14" height="14" viewBox="0 0 28 28" fill="none" aria-hidden>
            <polygon points="14,2 25,8 25,20 14,26 3,20 3,8" fill="currentColor" className="text-primary" />
            <polygon points="14,7 20,10.5 20,17.5 14,21 8,17.5 8,10.5" fill="currentColor" className="text-primary-foreground opacity-30" />
            <polygon points="14,11 17,12.75 17,16.25 14,18 11,16.25 11,12.75" fill="currentColor" className="text-primary-foreground opacity-70" />
          </svg>
          Powered by GraphQL Hive
        </a>
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Composition runs client-side via <span className="font-mono">{ENGINES[engine].packageName}</span> from <span className="font-mono">{ENGINES[engine].cdnName}</span>. State persisted in IndexedDB.
        </p>
      </div>
    </div>
  )
}

function SubgraphEditor({
  subgraph,
  onChange,
  onDelete,
  onAdd,
}: {
  subgraph: Subgraph | null
  onChange: (patch: Partial<Subgraph>) => void
  onDelete: () => void
  onAdd: () => void
}) {
  const nameRef = useRef<HTMLInputElement>(null)

  if (!subgraph) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <GitBranch className="h-5 w-5" />
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">No subgraph selected</p>
          <p className="text-xs text-muted-foreground">
            Add a new subgraph to start composing your supergraph.
          </p>
        </div>
        <Button size="sm" onClick={onAdd} className="gap-1.5">
          <Plus className="h-3.5 w-3.5" />
          Add subgraph
        </Button>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-2">
        <label htmlFor="subgraph-name" className="sr-only">
          Subgraph name
        </label>
        <Input
          id="subgraph-name"
          ref={nameRef}
          value={subgraph.name}
          onChange={(e) => onChange({ name: e.target.value })}
          placeholder="subgraph-name"
          className="h-7 max-w-xs border-transparent bg-transparent px-1.5 font-mono text-sm font-medium shadow-none focus-visible:border-input focus-visible:bg-muted/40"
        />
        <div className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onDelete}
          title="Delete subgraph"
          className="h-7 w-7 text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span className="sr-only">Delete</span>
        </Button>
      </div>
      <div className="min-h-0 flex-1 p-3">
        <SdlEditor
          value={subgraph.sdl}
          onChange={(v) => onChange({ sdl: v })}
          maxHeight="100%"
          placeholder="# Write your subgraph SDL here..."
        />
      </div>
    </div>
  )
}
