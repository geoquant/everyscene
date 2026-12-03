import { parseTlaValue, type TlaValue } from "./tla-value.ts"

/** One state of a behaviour: the action that led to it, its arguments and every variable. */
export interface Step {
  /** 0 is the initial state. */
  readonly index: number
  /** The spec action that produced this state, or `null` for the initial state. */
  readonly action: string | null
  /**
   * The action's arguments, read from the spec's event variable (see `eventVariable`).
   * Empty when the spec doesn't record them.
   */
  readonly params: ReadonlyArray<TlaValue>
  readonly state: { readonly [variable: string]: TlaValue }
}

export type CheckStatus =
  | "ok"
  | "invariant"
  | "deadlock"
  | "property"
  | "assumption"
  | "error"
  | (string & {})

/** What a model check found: a pass, or a violation with its shortest behaviour. */
export interface CheckResult {
  readonly status: CheckStatus
  /** The violated invariant or property. */
  readonly name?: string
  readonly distinct?: number
  readonly depth?: number
  /** The counterexample. Empty when the check passed. */
  readonly steps: ReadonlyArray<Step>
  /** Where it came from, for reports. */
  readonly spec?: string
  readonly config?: string
}

export interface ParseOptions {
  /**
   * The variable the spec uses to record each step's action and arguments, as a tuple such as
   * `<<"Deliver", 1>>`. TLC counterexamples name the action but not its arguments, so a spec
   * that should be replayed records them. Defaults to `"event"`.
   */
  readonly eventVariable?: string
  readonly spec?: string
  readonly config?: string
}

interface EverystateJson {
  status: string
  name?: string
  distinct?: number
  depth?: number
  trace?: Array<{ action: string | null; state: Record<string, string> }>
}

/** Reads `everystate -json` (or the same shape from TLC tooling) into a `CheckResult`. */
export function parseCheckResult(input: string | object, options: ParseOptions = {}): CheckResult {
  const json = (typeof input === "string" ? JSON.parse(input) : input) as EverystateJson
  const eventVariable = options.eventVariable ?? "event"
  const steps = (json.trace ?? []).map((entry, index): Step => {
    const state: Record<string, TlaValue> = {}
    for (const [name, printed] of Object.entries(entry.state)) state[name] = parseTlaValue(printed)
    return { index, action: entry.action, params: paramsOf(entry.action, state[eventVariable]), state }
  })
  return {
    status: json.status,
    ...(json.name !== undefined && { name: json.name }),
    ...(json.distinct !== undefined && { distinct: json.distinct }),
    ...(json.depth !== undefined && { depth: json.depth }),
    ...(options.spec !== undefined && { spec: options.spec }),
    ...(options.config !== undefined && { config: options.config }),
    steps,
  }
}

function paramsOf(action: string | null, event: TlaValue | undefined): TlaValue[] {
  if (action === null || !Array.isArray(event) || event[0] !== action) return []
  return event.slice(1)
}

/** One line per step, such as `2  Select("b")`, for logs and agent output. */
export function describeSteps(steps: ReadonlyArray<Step>): string {
  return steps
    .map((step) => `${String(step.index).padStart(2)}  ${describeStep(step)}`)
    .join("\n")
}

export function describeStep(step: Step): string {
  if (step.action === null) return "Init"
  return `${step.action}(${step.params.map((param) => JSON.stringify(param)).join(", ")})`
}
