/**
 * Gates put the order of async work in the test's hands.
 *
 * Wrap each piece of async work the spec models (a fetch, a socket frame, a timer) in
 * `gates.hold(key, work)`. With `mode: "held"` the work waits until the test calls
 * `gates.release(key)`, so a replay can deliver the reply to request 1 after the user has
 * switched conversations, exactly when the counterexample says. With `mode: "passthrough"`
 * (production and ordinary tests) `hold` runs the work at once.
 */
export interface Gates {
  readonly mode: "held" | "passthrough"
  /** Runs `work` now (passthrough) or when `release(key)` is called (held). */
  hold<T>(key: string, work: () => T | Promise<T>): Promise<T>
  /** Runs the held work for `key` and waits until its result has been delivered. */
  release(key: string): Promise<void>
  /** Rejects the held work for `key` with `error`. */
  fail(key: string, error: unknown): Promise<void>
  /** Keys held and not yet released, oldest first. */
  pending(): ReadonlyArray<string>
  /** Keys released so far, in order. A record of the schedule the test chose. */
  released(): ReadonlyArray<string>
}

export interface GatesOptions {
  readonly mode?: "held" | "passthrough"
  /**
   * Waits for everything a release causes to finish: promise callbacks, framework renders.
   * Defaults to a macrotask turn, which drains microtasks.
   */
  readonly settle?: () => Promise<void>
}

interface Held {
  run(): void
  reject(error: unknown): void
}

export class GateError extends Error {
  override name = "GateError"
}

export function createGates(options: GatesOptions = {}): Gates {
  const mode = options.mode ?? "held"
  const settle = options.settle ?? (() => new Promise<void>((done) => setTimeout(done, 0)))
  const held = new Map<string, Held>()
  const released: string[] = []

  const take = (key: string): Held => {
    const entry = held.get(key)
    if (!entry) {
      const waiting = [...held.keys()]
      throw new GateError(
        `Nothing is held at "${key}". ${waiting.length ? `Held: ${waiting.join(", ")}.` : "Nothing is held."}`,
      )
    }
    held.delete(key)
    return entry
  }

  return {
    mode,
    hold(key, work) {
      if (mode === "passthrough") return Promise.resolve().then(work)
      if (held.has(key)) throw new GateError(`"${key}" is already held. Give each piece of work its own key.`)
      return new Promise((resolve, reject) => {
        held.set(key, {
          run: () => Promise.resolve().then(work).then(resolve, reject),
          reject,
        })
      })
    },
    async release(key) {
      take(key).run()
      released.push(key)
      await settle()
    },
    async fail(key, error) {
      take(key).reject(error)
      released.push(key)
      await settle()
    },
    pending: () => [...held.keys()],
    released: () => [...released],
  }
}
