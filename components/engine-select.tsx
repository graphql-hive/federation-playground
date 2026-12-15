"use client"

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ENGINES, type Engine } from "@/lib/engines"

type Props = {
  value: Engine
  onChange: (engine: Engine) => void
}

export function EngineSelect({ value, onChange }: Props) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={value}
      onValueChange={(v) => {
        // Radix emits "" when the active item is clicked again: keep the current engine.
        if (v) onChange(v as Engine)
      }}
      aria-label="Composition engine"
      className="h-8"
    >
      {(Object.keys(ENGINES) as Engine[]).map((id) => (
        <ToggleGroupItem
          key={id}
          value={id}
          title={ENGINES[id].description}
          aria-label={ENGINES[id].description}
          className="h-8 px-2.5 text-xs data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
        >
          {ENGINES[id].label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
