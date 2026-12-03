import type { ChatStore, ChatStoreOptions } from "@everyscene-examples/chat-core"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { createGates } from "everyscene"
import type { ComponentType } from "react"

/**
 * A conventional test suite for the chat, the kind a developer or agent writes: one flow per test,
 * each reply awaited before the next step. Written against the fixed app before any mutant
 * existed, and not changed for the benchmark.
 */
export interface Subject {
  readonly createStore: (options: ChatStoreOptions) => ChatStore
  readonly App: ComponentType<{ store: ChatStore }>
}

const reply = (prompt: string) => `Answer: ${prompt}`

function mount(subject: Subject, mode: "held" | "passthrough" = "passthrough") {
  const gates = createGates({ mode })
  const store = subject.createStore({ gates, staleGuard: "owner", reply })
  render(<subject.App store={store} />)
  return { gates }
}

async function send(text: string) {
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: text } })
  fireEvent.click(screen.getByRole("button", { name: "Send" }))
}

function open(title: string) {
  fireEvent.click(within(screen.getByRole("navigation", { name: "Conversations" })).getByRole("button", { name: title }))
}

const transcript = () => screen.getByRole("region", { name: "Transcript" })

export const baselineTests: ReadonlyArray<{ name: string; run: (subject: Subject) => Promise<void> }> = [
  {
    name: "shows the prompt and then the reply",
    async run(subject) {
      mount(subject)
      await act(() => send("Is the deploy safe?"))
      await within(transcript()).findByText("Answer: Is the deploy safe?")
      within(transcript()).getByText("Is the deploy safe?")
    },
  },
  {
    name: "keeps each conversation's messages separate",
    async run(subject) {
      mount(subject)
      await act(() => send("Deploy question"))
      await within(transcript()).findByText("Answer: Deploy question")
      await act(async () => open("Billing question"))
      within(transcript()).getByText("No messages yet.")
      await act(async () => open("Deploy plan"))
      within(transcript()).getByText("Answer: Deploy question")
    },
  },
  {
    name: "shows Thinking… until the reply arrives",
    async run(subject) {
      const { gates } = mount(subject, "held")
      await act(() => send("Slow question"))
      within(transcript()).getByText("Thinking…")
      await act(() => gates.release("reply:1"))
      within(transcript()).getByText("Answer: Slow question")
      if (within(transcript()).queryByText("Thinking…")) throw new Error("Thinking… still shown after the reply")
    },
  },
  {
    name: "chats in both conversations",
    async run(subject) {
      mount(subject)
      await act(() => send("First"))
      await within(transcript()).findByText("Answer: First")
      await act(async () => open("Billing question"))
      await act(() => send("Second"))
      await within(transcript()).findByText("Answer: Second")
      if (within(transcript()).queryByText("Answer: First")) throw new Error("Billing question shows Deploy plan's reply")
    },
  },
]

/** Runs the suite and returns the names of the tests that failed. */
export async function runBaseline(subject: Subject): Promise<string[]> {
  const failed: string[] = []
  for (const test of baselineTests) {
    try {
      await test.run(subject)
    } catch {
      failed.push(test.name)
    } finally {
      cleanup()
    }
  }
  return failed
}
