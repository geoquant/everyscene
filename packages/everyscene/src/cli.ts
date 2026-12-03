#!/usr/bin/env node
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { parseArgs } from "node:util"
import { describeSteps, parseCheckResult } from "./counterexample.ts"
import { check, conform } from "./everystate.ts"

const usage = `everyscene: replay model-checker counterexamples in your real UI

Usage:
  everyscene check <Spec.tla> [--config Spec.cfg] [--out file.json] [--json]
      Model-check with everystate. On a violation, print the counterexample with each
      action's arguments and save it for replay. Exit 0 pass, 12 violation, 1 error.

  everyscene conform <Spec.tla> --trace run.jsonl [--config Spec.cfg] [-- everystate flags]
      Check that a recorded run of the real app is a behaviour the spec allows.
      Exit 0 conforms, 20 diverges, 12 allowed but violates an invariant.

  everyscene show <counterexample.json>
      Print a saved counterexample.

Replaying runs in your test runner: import { check, replay } from "everyscene".
`

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  if (!command || command === "help" || command === "--help" || command === "-h") {
    process.stdout.write(usage)
    return 0
  }
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      config: { type: "string" },
      out: { type: "string" },
      trace: { type: "string" },
      json: { type: "boolean" },
      event: { type: "string" },
    },
  })
  const target = positionals[0]
  if (!target) {
    process.stderr.write(`Missing a file.\n\n${usage}`)
    return 1
  }

  if (command === "check") {
    const result = await check({
      spec: target,
      ...(values.config !== undefined && { config: values.config }),
      ...(values.event !== undefined && { eventVariable: values.event }),
    })
    if (values.json) process.stdout.write(JSON.stringify(result) + "\n")
    if (result.status === "ok") {
      if (!values.json) process.stdout.write(`✓ ${basename(target)}: no violation in ${result.distinct ?? "?"} distinct states.\n`)
      return 0
    }
    const out = values.out ?? join(".everyscene", `${basename(target, ".tla")}.counterexample.json`)
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, JSON.stringify(result, null, 2) + "\n")
    if (!values.json) {
      process.stdout.write(
        `✗ ${basename(target)}: ${result.status} ${result.name ?? ""} in ${result.steps.length} states\n\n${describeSteps(result.steps)}\n\nSaved ${out}. Replay it against the app with replay().\n`,
      )
    }
    return 12
  }

  if (command === "conform") {
    if (!values.trace) {
      process.stderr.write("conform needs --trace run.jsonl\n")
      return 1
    }
    const result = await conform({
      spec: target,
      trace: await readFile(values.trace, "utf8"),
      ...(values.config !== undefined && { config: values.config }),
      args: positionals.slice(1),
    })
    process.stdout.write(values.json ? JSON.stringify(result.report) + "\n" : result.output)
    return result.exitCode
  }

  if (command === "show") {
    const saved = JSON.parse(await readFile(target, "utf8"))
    const result = "steps" in saved ? saved : parseCheckResult(saved)
    process.stdout.write(`${result.status} ${result.name ?? ""}\n${describeSteps(result.steps)}\n`)
    return 0
  }

  process.stderr.write(`Unknown command "${command}".\n\n${usage}`)
  return 1
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  },
)
