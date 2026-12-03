/**
 * The parts of everyscene that need Node: running everystate and writing files. Import these in
 * tests and scripts; app code imports from "everyscene", which runs anywhere.
 */
import { mkdir, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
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

