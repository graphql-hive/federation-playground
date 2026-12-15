export type DiffLine = { type: "same" | "add" | "del"; text: string }

/** Above this many LCS cells, the changed region is shown as removed + added instead. */
const MAX_LCS_CELLS = 16_000_000

/** Line diff of `a` → `b`: an LCS over the lines between their common prefix and suffix. */
export function diffLines(a: string, b: string): DiffLine[] {
  const A = a.split("\n")
  const B = b.split("\n")

  let start = 0
  while (start < A.length && start < B.length && A[start] === B[start]) start++
  let endA = A.length
  let endB = B.length
  while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
    endA--
    endB--
  }

  const out: DiffLine[] = []
  for (let i = 0; i < start; i++) out.push({ type: "same", text: A[i] })

  const n = endA - start
  const m = endB - start
  if (n * m > MAX_LCS_CELLS) {
    for (let i = start; i < endA; i++) out.push({ type: "del", text: A[i] })
    for (let j = start; j < endB; j++) out.push({ type: "add", text: B[j] })
  } else if (n > 0 || m > 0) {
    // lcs[i][j]: LCS length of A[start+i..endA) and B[start+j..endB)
    const w = m + 1
    const lcs = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] =
          A[start + i] === B[start + j]
            ? lcs[(i + 1) * w + j + 1] + 1
            : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (A[start + i] === B[start + j]) {
        out.push({ type: "same", text: A[start + i] })
        i++
        j++
      } else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) {
        out.push({ type: "del", text: A[start + i++] })
      } else {
        out.push({ type: "add", text: B[start + j++] })
      }
    }
    while (i < n) out.push({ type: "del", text: A[start + i++] })
    while (j < m) out.push({ type: "add", text: B[start + j++] })
  }

  for (let i = endA; i < A.length; i++) out.push({ type: "same", text: A[i] })
  return out
}

export type DiffHunk =
  | { type: "lines"; lines: DiffLine[] }
  | { type: "collapsed"; count: number }

/** Groups a diff into changed lines with `context` unchanged lines around them. */
export function toHunks(lines: DiffLine[], context = 3): DiffHunk[] {
  const keep = new Array<boolean>(lines.length).fill(false)
  lines.forEach((line, i) => {
    if (line.type === "same") return
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) {
      keep[k] = true
    }
  })
  const hunks: DiffHunk[] = []
  let i = 0
  while (i < lines.length) {
    if (keep[i]) {
      const chunk: DiffLine[] = []
      while (i < lines.length && keep[i]) chunk.push(lines[i++])
      hunks.push({ type: "lines", lines: chunk })
    } else {
      let count = 0
      while (i < lines.length && !keep[i]) {
        count++
        i++
      }
      hunks.push({ type: "collapsed", count })
    }
  }
  return hunks
}

export function diffStats(lines: DiffLine[]) {
  let added = 0
  let removed = 0
  for (const l of lines) {
    if (l.type === "add") added++
    else if (l.type === "del") removed++
  }
  return { added, removed }
}
