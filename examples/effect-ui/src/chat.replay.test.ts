import { resolve } from "node:path"
import { Story } from "@effect/ui/testing"
import { check, formatReport, replay, writeStoryboard } from "everyscene/node"
import { describe, expect, it } from "vitest"
import { effectUiAdapter } from "./adapter.ts"
import { Chat, ChatMessage, FetchReply } from "./Chat.ts"

const spec = resolve(import.meta.dirname, "../../spec/Chat.tla")
const out = (name: string) => resolve(import.meta.dirname, `../.everyscene/${name}.html`)

describe("Chat.tla against the Effect UI Component", () => {
  it("reproduces the stale reply in the shipped code", async () => {
    // Arrange
    const counterexample = await check({ spec })

    // Act
    const report = await replay(counterexample, effectUiAdapter())
    await writeStoryboard(out("effect-ui-bug"), report)

    // Assert
    expect(report.status, formatReport(report)).toBe("reproduced")
    expect(report.steps.at(-1)?.observed).toEqual({ active: "b", replies: [1] })
  })

  it("does not follow the counterexample once replies are guarded by owner", async () => {
    // Arrange
    const counterexample = await check({ spec })

    // Act
    const report = await replay(counterexample, effectUiAdapter("owner"))
    await writeStoryboard(out("effect-ui-fixed"), report)

    // Assert
    expect(report.status, formatReport(report)).toBe("diverged")
    expect(report.divergedAt).toBe(3)
  })
})

/**
 * Effect UI can search settlement orders itself. The spec and `Story.explore` are two independent
 * models of the same promise; they should agree on the bug and on the fix.
 */
describe("Story.explore agrees with the spec", () => {
  const explore = (staleGuard: "active-request" | "owner") =>
    Story.explore(Chat, { staleGuard }, {
      messages: [
        ChatMessage.SubmittedPrompt({ prompt: "Is the deploy safe?" }),
        ChatMessage.ClickedConversation({ conversation: "a" }),
        ChatMessage.ClickedConversation({ conversation: "b" }),
      ],
      commands: [[FetchReply, { success: ({ requestId }) => [ChatMessage.SucceededFetchReply({ requestId, text: "Reply" })] }]],
      // NoCrossTalk from Chat.tla: every reply sits in the conversation that asked for it.
      invariant: ({ model }) =>
        (["a", "b"] as const).every((conversation) =>
          model.transcripts[conversation]
            .filter((entry) => entry.role === "assistant")
            .every((entry) => model.owner.find((o) => o.requestId === entry.requestId)?.conversation === conversation),
        ),
      depth: 4,
    })

  it("finds the same shortest failure", () => {
    // Arrange
    const run = () => explore("active-request")

    // Act
    const failure = (() => {
      try {
        run()
        return undefined
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })()

    // Assert: Submit, switch to b, reply arrives. Four states, like the spec's counterexample.
    expect(failure).toBeDefined()
    expect(failure).toMatch(/SubmittedPrompt[\s\S]*ClickedConversation[\s\S]*"b"[\s\S]*FetchReply/)
  })

  it("passes the fixed component", () => {
    // Arrange
    const run = () => explore("owner")

    // Act
    const explored = run()

    // Assert
    expect(explored.states).toBeGreaterThan(0)
  })
})
