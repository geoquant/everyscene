import { describeStep, type CheckResult, type Step } from "./counterexample.ts"
import type { TlaValue } from "./tla-value.ts"

/**
 * A scene is what both sides can agree on: the part of the state a person (or an agent) can see.
 * The spec's side is derived from its variables, the app's side is read from the running UI.
 */
export type Scene = { readonly [key: string]: unknown }

/** Something captured from the UI at a step, for the storyboard: HTML, an accessibility tree, a screenshot path. */
export interface Capture {
  readonly html?: string
  readonly text?: string
  readonly image?: string
}

/**
 * Connects a spec to one running app. `everyscene` drives the app through `actions`, reads it
 * through `observe`, and compares that with `scene(specState)` after every step.
 */
export interface Adapter<Context> {
  readonly name: string
  /** Mounts a fresh app for one replay. */
  setup(): Context | Promise<Context>
  teardown?(context: Context): void | Promise<void>
  /**
   * One function per spec action, called with the action's arguments. Drive the app the way a
   * person or agent would: click, type, call the agent bridge, release a gate.
   */
  readonly actions: {
    readonly [action: string]: (context: Context, ...params: any[]) => void | Promise<void>
  }
  /** The spec's state as a scene. */
  scene(state: { readonly [variable: string]: TlaValue }, context: Context): Scene
  /** The running app as a scene, in the same shape. */
  observe(context: Context): Scene | Promise<Scene>
  /** Captures the UI after a step, for the storyboard. */
  capture?(context: Context, step: Step): Capture | Promise<Capture>
}

export interface SceneDifference {
  readonly key: string
  readonly expected: unknown
  readonly observed: unknown
}

export interface ReplayedStep {
  readonly index: number
  readonly action: string | null
  readonly params: ReadonlyArray<TlaValue>
  readonly label: string
  readonly expected: Scene
  readonly observed: Scene
  readonly differences: ReadonlyArray<SceneDifference>
  readonly capture?: Capture
  /** Set when the action itself threw. */
  readonly error?: string
}

export interface ReplayReport {
  readonly adapter: string
  readonly spec?: string
  /** The invariant the counterexample violates. */
  readonly invariant?: string
  /**
   * `reproduced`: the app followed every step of the counterexample and showed the bad state at the
   * end, so the bug is in the code. `diverged`: the app left the counterexample at `divergedAt`,
   * because the code doesn't have the bug or the adapter doesn't describe it.
   */
  readonly status: "reproduced" | "diverged"
  readonly divergedAt?: number
  readonly steps: ReadonlyArray<ReplayedStep>
}

export interface ReplayOptions {
  /** Keep going after the first divergence. Off by default: later steps rarely mean anything. */
  readonly continueAfterDivergence?: boolean
}

/** Replays a counterexample against the real app. */
export async function replay<Context>(
  result: CheckResult,
  adapter: Adapter<Context>,
  options: ReplayOptions = {},
): Promise<ReplayReport> {
  if (result.steps.length === 0) {
    throw new Error(`Nothing to replay: the check ${result.status === "ok" ? "passed" : `ended with ${result.status}`} and has no counterexample.`)
  }
  const context = await adapter.setup()
  const steps: ReplayedStep[] = []
  let divergedAt: number | undefined
  try {
    for (const step of result.steps) {
      let error: string | undefined
      if (step.action !== null) {
        const run = adapter.actions[step.action]
        if (!run) {
          throw new Error(
            `Adapter "${adapter.name}" has no action "${step.action}". It has: ${Object.keys(adapter.actions).join(", ")}.`,
          )
        }
        try {
          await run(context, ...step.params)
        } catch (thrown) {
          error = thrown instanceof Error ? thrown.message : String(thrown)
        }
      }
      const expected = adapter.scene(step.state, context)
      const observed = await adapter.observe(context)
      const differences = compareScenes(expected, observed)
      const capture = adapter.capture ? await adapter.capture(context, step) : undefined
      steps.push({
        index: step.index,
        action: step.action,
        params: step.params,
        label: describeStep(step),
        expected,
        observed,
        differences,
        ...(capture !== undefined && { capture }),
        ...(error !== undefined && { error }),
      })
      if ((differences.length > 0 || error !== undefined) && divergedAt === undefined) {
        divergedAt = step.index
        if (!options.continueAfterDivergence) break
      }
    }
  } finally {
    await adapter.teardown?.(context)
  }
  return {
    adapter: adapter.name,
    ...(result.spec !== undefined && { spec: result.spec }),
    ...(result.name !== undefined && { invariant: result.name }),
    status: divergedAt === undefined ? "reproduced" : "diverged",
    ...(divergedAt !== undefined && { divergedAt }),
    steps,
  }
}

export function compareScenes(expected: Scene, observed: Scene): SceneDifference[] {
  const keys = new Set([...Object.keys(expected), ...Object.keys(observed)])
  const differences: SceneDifference[] = []
  for (const key of keys) {
    if (stableJson(expected[key]) !== stableJson(observed[key])) {
      differences.push({ key, expected: expected[key], observed: observed[key] })
    }
  }
  return differences
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => a.localeCompare(b)))
      : inner,
  ) ?? "undefined"
}

/** A short text summary for test output and agents. */
export function formatReport(report: ReplayReport): string {
  const lines = [
    `${report.status === "reproduced" ? "REPRODUCED" : "DIVERGED"}  ${report.invariant ?? "counterexample"} on ${report.adapter}`,
  ]
  for (const step of report.steps) {
    const mark = step.differences.length || step.error ? "✗" : "✓"
    lines.push(`  ${mark} ${String(step.index).padStart(2)}  ${step.label}`)
    if (step.error) lines.push(`        action threw: ${step.error}`)
    for (const difference of step.differences) {
      lines.push(
        `        ${difference.key}: spec ${JSON.stringify(difference.expected)}, app ${JSON.stringify(difference.observed)}`,
      )
    }
  }
  if (report.status === "reproduced") {
    lines.push(`  The app followed all ${report.steps.length} steps and ended in the state the spec forbids.`)
  } else {
    lines.push(`  The app left the counterexample at step ${report.divergedAt}.`)
  }
  return lines.join("\n")
}
