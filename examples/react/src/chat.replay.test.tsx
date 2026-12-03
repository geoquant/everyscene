import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { check, formatReport, replay, writeStoryboard } from "everyscene/node"
import { describe, expect, it } from "vitest"
import { reactAdapter } from "./adapter.tsx"

const spec = resolve(import.meta.dirname, "../../spec/Chat.tla")
const css = readFileSync(resolve(import.meta.dirname, "styles.css"), "utf8")
const out = (name: string) => resolve(import.meta.dirname, `../.everyscene/${name}.html`)

describe("Chat.tla against the React app", () => {
  it("reproduces the stale reply in the shipped code", async () => {
    // Arrange
    const counterexample = await check({ spec })

    // Act
    const report = await replay(counterexample, reactAdapter())
    await writeStoryboard(out("react-bug"), report, { css })

    // Assert
    expect(report.status, formatReport(report)).toBe("reproduced")
    expect(report.steps.at(-1)?.observed).toEqual({ active: "b", replies: [1], thinking: false })
  })

  it("does not follow the counterexample once replies are guarded by owner", async () => {
    // Arrange
    const counterexample = await check({ spec })

    // Act
    const report = await replay(counterexample, reactAdapter({ staleGuard: "owner" }))
    await writeStoryboard(out("react-fixed"), report, { css })

    // Assert
    expect(report.status, formatReport(report)).toBe("diverged")
    expect(report.divergedAt).toBe(3)
    expect(report.steps.at(-1)?.observed).toEqual({ active: "b", replies: [], thinking: false })
  })
})
