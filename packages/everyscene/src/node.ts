/**
 * The parts of everyscene that need Node: running everystate and writing files. Import these in
 * tests and scripts; app code imports from "everyscene", which runs anywhere.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { dirname } from "node:path"
import { check, type CheckOptions } from "./everystate.ts"
import { parseDot, type StateGraph } from "./graph.ts"
import type { ReplayReport } from "./replay.ts"
import { renderStoryboard, type StoryboardOptions } from "./storyboard.ts"

export * from "./index.ts"
export { check, conform, type CheckOptions, type ConformOptions, type ConformResult } from "./everystate.ts"

export async function writeStoryboard(
  path: string,
  report: ReplayReport,
  options: StoryboardOptions = {},
): Promise<string> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, renderStoryboard(report, options))
  return path
}


/** Every reachable state and transition of a spec, from `everystate -dump dot,actionlabels`. */
export async function stateGraph(options: Omit<CheckOptions, "eventVariable">): Promise<StateGraph> {
  const dir = await mkdtemp(join(tmpdir(), "everyscene-graph-"))
  try {
    const path = join(dir, "graph.dot")
    const result = await check({ ...options, args: [...(options.args ?? []), "-dump", "dot,actionlabels", path] })
    if (result.status !== "ok") {
      throw new Error(`stateGraph needs a spec that passes; it ended with ${result.status} ${result.name ?? ""}. Use the fixed config.`)
    }
    return parseDot(await readFile(path, "utf8"))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
