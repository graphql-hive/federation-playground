"use client"

import { useCallback, useEffect, useState } from "react"
import { fetchRegistryInfo, type VersionEntry } from "@/lib/registry"
import { ENGINES, type Engine } from "@/lib/engines"

export type RegistryState = {
  versions: VersionEntry[]
  latest: string | null
  loading: boolean
  error: string | null
  reload: () => void
}

type Loaded = {
  engine: Engine
  versions: VersionEntry[]
  latest: string | null
  error: string | null
}

/** The npm versions of an engine's package. */
export function useRegistry(engine: Engine): RegistryState {
  // Tagged with its engine, so a render right after the engine changes never sees the
  // previous engine's versions.
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const ctrl = new AbortController()
    let mounted = true
    setLoaded(null)
    fetchRegistryInfo(ENGINES[engine].packageName, ctrl.signal)
      .then((info) => {
        if (!mounted) return
        setLoaded({
          engine,
          versions: info.versions,
          latest: info.latest || info.versions[0]?.version || null,
          error: null,
        })
      })
      .catch((err) => {
        if (!mounted) return
        if ((err as Error).name === "AbortError") return
        setLoaded({
          engine,
          versions: [],
          latest: null,
          error: err instanceof Error ? err.message : String(err),
        })
      })
    return () => {
      mounted = false
      ctrl.abort()
    }
  }, [engine, reloadKey])

  const reload = useCallback(() => setReloadKey((n) => n + 1), [])
  const current = loaded?.engine === engine ? loaded : null
  return {
    versions: current?.versions ?? [],
    latest: current?.latest ?? null,
    loading: !current,
    error: current?.error ?? null,
    reload,
  }
}
