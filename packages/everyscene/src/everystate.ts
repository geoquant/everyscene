import { spawn } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { parseCheckResult, type CheckResult, type ParseOptions } from "./counterexample.ts"
import type { TraceLine } from "./recorder.ts"

export interface CheckOptions extends Pick<ParseOptions, "eventVariable"> {
  /** Path to the `.tla` module. */
  readonly spec: string
  /** Path to the `.cfg`. Defaults to the spec's name with `.cfg`, as TLC does. */
  readonly config?: string
  readonly cwd?: string
  /** Extra everystate flags, such as `["-workers", "auto"]`. */
  readonly args?: ReadonlyArray<string>
}

/**
 * Model-checks a spec with everystate and returns the result with a parsed counterexample.
 * A violation resolves; only a spec that fails to parse or run rejects.
 */
export async function check(options: CheckOptions): Promise<CheckResult> {
  const cwd = options.cwd ?? process.cwd()
  const spec = resolve(cwd, options.spec)
  const args = ["-json", ...(options.config ? ["-config", resolve(cwd, options.config)] : []), ...(options.args ?? []), spec]
  const { stdout, stderr, code } = await runEverystate(args, cwd)
  const line = lastJsonLine(stdout)
  if (!line) throw new Error(`everystate exited ${code} without a JSON result:\n${stderr || stdout}`)
  return parseCheckResult(line, {
    spec: options.spec,
    ...(options.config !== undefined && { config: options.config }),
    ...(options.eventVariable !== undefined && { eventVariable: options.eventVariable }),
  })
}

export interface ConformOptions {
  readonly spec: string
  readonly config?: string
  readonly cwd?: string
  /** The recorded run, as observations or JSONL text. */
  readonly trace: ReadonlyArray<TraceLine> | string
  /** Extra flags such as `["-hidden", "1"]` or `["-stutter"]`. */
  readonly args?: ReadonlyArray<string>
}

export interface ConformResult {
  /** `conforms` (exit 0), `diverges` (20) or `violates` (12: the run is allowed but breaks an invariant). */
  readonly verdict: "conforms" | "diverges" | "violates" | "error"
  readonly exitCode: number
  readonly report: Record<string, unknown> | undefined
  readonly output: string
}

/** Checks that a recorded run of the real code is a behaviour the spec allows (`everystate conform`). */
export async function conform(options: ConformOptions): Promise<ConformResult> {
  const cwd = options.cwd ?? process.cwd()
  const dir = await mkdtemp(join(tmpdir(), "everyscene-"))
  try {
    const tracePath = join(dir, "trace.jsonl")
    const text = typeof options.trace === "string"
      ? options.trace
      : options.trace.map((line) => JSON.stringify(line)).join("\n") + "\n"
    await writeFile(tracePath, text)
    const args = [
      "conform",
      "-json",
      "-trace",
      tracePath,
      ...(options.config ? ["-config", resolve(cwd, options.config)] : []),
      ...(options.args ?? []),
      resolve(cwd, options.spec),
    ]
    const { stdout, stderr, code } = await runEverystate(args, cwd)
    const line = lastJsonLine(stdout)
    const verdict = code === 0 ? "conforms" : code === 20 ? "diverges" : code === 12 ? "violates" : "error"
    return {
      verdict,
      exitCode: code,
      report: line ? (JSON.parse(line) as Record<string, unknown>) : undefined,
      output: stdout + stderr,
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function everystateCommand(): { command: string; prefix: string[] } {
  const override = process.env.EVERYSTATE_BIN
  if (override) return { command: override, prefix: [] }
  const require = createRequire(import.meta.url)
  const entry = require.resolve("everystate")
  return { command: process.execPath, prefix: [join(dirname(entry), "..", "bin", "everystate.mjs")] }
}

function runEverystate(args: ReadonlyArray<string>, cwd: string) {
  const { command, prefix } = everystateCommand()
  return new Promise<{ stdout: string; stderr: string; code: number }>((done, fail) => {
    const child = spawn(command, [...prefix, ...args], { cwd })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => (stdout += chunk))
    child.stderr.on("data", (chunk) => (stderr += chunk))
    child.on("error", fail)
    child.on("close", (code) => done({ stdout, stderr, code: code ?? 1 }))
  })
}

function lastJsonLine(output: string): string | undefined {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("{"))
    .at(-1)
}
