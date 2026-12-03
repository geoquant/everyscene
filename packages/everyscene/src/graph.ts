import type { CheckResult, Step } from "./counterexample.ts"
import { replay, type Adapter, type ReplayReport } from "./replay.ts"
import { parseTlaValue, type TlaValue } from "./tla-value.ts"

/** Every reachable state of a spec and the labelled transitions between them. */
export interface StateGraph {
  readonly states: ReadonlyMap<string, { readonly [variable: string]: TlaValue }>
  readonly initial: ReadonlyArray<string>
  readonly edges: ReadonlyArray<{ readonly from: string; readonly to: string; readonly label: string }>
}

/** Parses the graph `everystate -dump dot,actionlabels` (or TLC `-dump dot`) writes. */
export function parseDot(dot: string): StateGraph {
  const states = new Map<string, Record<string, TlaValue>>()
  const initial = new Set<string>()
  const edges = new Map<string, { from: string; to: string; label: string }>()
  const label = (attributes: string) => {
    const match = /label="((?:[^"\\]|\\.)*)"/.exec(attributes)
    return match ? unescapeDot(match[1]!) : ""
  }
  for (const line of dot.split("\n")) {
    const edge = /^\s*(-?\d+)\s*->\s*(-?\d+)\s*\[(.*)\];?\s*$/.exec(line)
    if (edge) {
      const [, from, to, attributes] = edge
      const name = label(attributes!)
      edges.set(`${from}>${to}>${name}`, { from: from!, to: to!, label: name })
      continue
    }
    const node = /^\s*(-?\d+)\s*\[(.*)\];?\s*$/.exec(line)
    if (!node) continue
    const [, id, attributes] = node
    if (/style\s*=\s*filled/.test(attributes!)) initial.add(id!)
    if (states.has(id!)) continue
    const state: Record<string, TlaValue> = {}
    for (const conjunct of label(attributes!).split("\n")) {
      const match = /^\/\\\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]*)$/.exec(conjunct.trim())
      if (match) state[match[1]!] = parseTlaValue(match[2]!)
    }
    states.set(id!, state)
  }
  return { states, initial: [...initial], edges: [...edges.values()] }
}

function unescapeDot(text: string): string {
  return text.replace(/\\(.)/g, (_all, char: string) => (char === "n" ? "\n" : char))
}

/**
 * Behaviours that together take every transition of the graph at least once. Each one is the
 * shortest path to a transition's source followed by that transition; paths that are a prefix of
 * a longer one are dropped. The spec is the oracle: replaying all of them checks that the app
 * agrees with the spec on every step it allows, not only on the one counterexample.
 */
export function transitionTour(graph: StateGraph, options: { readonly eventVariable?: string } = {}): CheckResult[] {
  const eventVariable = options.eventVariable ?? "event"
  const outgoing = new Map<string, Array<{ to: string; label: string }>>()
  for (const edge of graph.edges) {
    if (edge.from === edge.to) continue
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), { to: edge.to, label: edge.label }])
  }
  // Breadth first from the initial states: the shortest path to every state.
  const pathTo = new Map<string, string[]>()
  const queue: string[] = []
  for (const id of graph.initial) {
    pathTo.set(id, [id])
    queue.push(id)
  }
  while (queue.length) {
    const id = queue.shift()!
    for (const { to } of outgoing.get(id) ?? []) {
      if (pathTo.has(to)) continue
      pathTo.set(to, [...pathTo.get(id)!, to])
      queue.push(to)
    }
  }
  const paths: string[][] = []
  for (const edge of graph.edges) {
    const prefix = pathTo.get(edge.from)
    if (prefix && edge.from !== edge.to) paths.push([...prefix, edge.to])
  }
  paths.sort((a, b) => b.length - a.length)
  const kept: string[][] = []
  const keys = new Set<string>()
  for (const path of paths) {
    const key = path.join(">")
    if (kept.some((longer) => longer.join(">").startsWith(key + ">")) || keys.has(key)) continue
    keys.add(key)
    kept.push(path)
  }
  return kept.reverse().map((path) => ({
    status: "behaviour",
    steps: path.map((id, index): Step => {
      const state = graph.states.get(id)!
      const event = state[eventVariable]
      const action = index === 0 || !Array.isArray(event) ? null : String(event[0])
      return { index, action, params: index === 0 || !Array.isArray(event) ? [] : event.slice(1), state }
    }),
  }))
}

export interface ExploreReport {
  readonly adapter: string
  readonly behaviours: number
  readonly transitions: number
  readonly steps: number
  /** Behaviours where the app disagreed with the spec, shortest first. */
  readonly failures: ReadonlyArray<ReplayReport>
}

/** Replays every behaviour of a transition tour against the app. */
export async function explore<Context>(
  graph: StateGraph,
  adapter: Adapter<Context>,
  options: { readonly eventVariable?: string; readonly stopAfter?: number } = {},
): Promise<ExploreReport> {
  const tour = transitionTour(graph, options)
  const failures: ReplayReport[] = []
  let steps = 0
  for (const behaviour of tour) {
    const report = await replay(behaviour, adapter)
    steps += report.steps.length
    if (report.status === "diverged") {
      failures.push(report)
      if (options.stopAfter !== undefined && failures.length >= options.stopAfter) break
    }
  }
  failures.sort((a, b) => a.steps.length - b.steps.length)
  return {
    adapter: adapter.name,
    behaviours: tour.length,
    transitions: graph.edges.filter((edge) => edge.from !== edge.to).length,
    steps,
    failures,
  }
}

export function formatExplore(report: ExploreReport): string {
  const head = `${report.failures.length ? "DISAGREES" : "AGREES"}  ${report.adapter}: ${report.behaviours} behaviours, ${report.transitions} transitions, ${report.steps} steps`
  const first = report.failures[0]
  if (!first) return head
  const diverged = first.steps.find((step) => step.index === first.divergedAt)
  return [
    head,
    `  shortest disagreement: ${first.steps.map((step) => step.label).join(" → ")}`,
    ...(diverged?.differences ?? []).map(
      (d) => `    ${d.key}: spec ${JSON.stringify(d.expected)}, app ${JSON.stringify(d.observed)}`,
    ),
    ...(diverged?.error ? [`    action threw: ${diverged.error}`] : []),
  ].join("\n")
}

