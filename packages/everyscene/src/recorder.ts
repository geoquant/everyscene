/** One observation of the running app, in the format `everystate conform` reads. */
export interface TraceLine {
  readonly action?: string
  /** The action's arguments, in order or by name. */
  readonly params?: ReadonlyArray<unknown> | { readonly [name: string]: unknown }
  /** Some or all spec variables after the step. Leave out what this code doesn't know. */
  readonly state?: { readonly [variable: string]: unknown }
  readonly ts?: number
}

export interface Recorder {
  /**
   * Records one step where it takes effect in the code, using the spec's action and variable
   * names. Call it with `action: null` once for the initial state.
   */
  observe(
    action: string | null,
    state?: { readonly [variable: string]: unknown },
    params?: TraceLine["params"],
  ): void
  lines(): ReadonlyArray<TraceLine>
  toJsonl(): string
  clear(): void
}

export function createRecorder(options: { readonly timestamps?: boolean } = {}): Recorder {
  let lines: TraceLine[] = []
  return {
    observe(action, state, params) {
      lines.push({
        ...(action !== null && { action }),
        ...(params !== undefined && { params }),
        ...(state !== undefined && { state }),
        ...(options.timestamps && { ts: Date.now() }),
      })
    },
    lines: () => [...lines],
    toJsonl: () => lines.map((line) => JSON.stringify(line)).join("\n") + "\n",
    clear: () => {
      lines = []
    },
  }
}

/** A recorder that does nothing, for production builds. */
export const noopRecorder: Recorder = {
  observe() {},
  lines: () => [],
  toJsonl: () => "",
  clear() {},
}
