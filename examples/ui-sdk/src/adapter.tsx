import { createChatStore, type ChatStoreOptions, type Conversation } from "@everyscene-examples/chat-core"
import { createAgent } from "@ui-sdk/react/agent"
import { act, cleanup, render } from "@testing-library/react"
import { createGates, type Adapter, type Gates } from "everyscene"
import { App } from "./App.tsx"

type Agent = ReturnType<typeof createAgent>

interface Context {
  readonly gates: Gates
  readonly agent: Agent
  readonly container: HTMLElement
  readonly requestIds: Map<number, number>
}

/**
 * Drives the UI SDK app through its agent bridge: the same `act` calls an AI agent would make.
 * A replay that passes here means an agent using your app can walk into the bug too.
 */
export function uiSdkAdapter(options: Pick<ChatStoreOptions, "staleGuard"> = {}): Adapter<Context> {
  const act_ = async (agent: Agent, steps: Parameters<Agent["act"]>[0]["steps"]) => {
    let result: Awaited<ReturnType<Agent["act"]>> | undefined
    await act(async () => {
      result = await agent.act({ steps })
    })
    if (!result?.ok) throw new Error(`agent.act failed: ${JSON.stringify(result?.error)}`)
  }

  return {
    name: `UI SDK agent bridge (${options.staleGuard ?? "active-request"} guard)`,
    setup() {
      const gates = createGates()
      const store = createChatStore({ gates, ...options })
      const agent = createAgent()
      const { container } = render(<App store={store} />)
      return { gates, agent, container, requestIds: new Map() }
    },
    teardown: () => cleanup(),
    actions: {
      async Submit(app, specRequest: number) {
        await act_(app.agent, [
          { ref: "Message", action: "setValue", args: ["Is the deploy safe?"] },
          { ref: "Send", action: "press" },
        ])
        app.requestIds.set(specRequest, app.requestIds.size + 1)
      },
      async Select(app, conversation: Conversation) {
        await act_(app.agent, [{ ref: "Conversations", action: "setValue", args: [conversation] }])
      },
      async Deliver(app, specRequest: number) {
        await act(() => app.gates.release(`reply:${app.requestIds.get(specRequest)}`))
      },
    },
    scene: (state) => {
      const active = state.active as Conversation
      const transcript = state.transcript as Record<Conversation, number[]>
      return { active, replies: transcript[active] }
    },
    observe(app) {
      // The open conversation comes from the bridge's snapshot, as an agent would read it.
      const list = app.agent.snapshot().find((entry) => entry.label === "Conversations")
      const toSpec = new Map([...app.requestIds].map(([spec, code]) => [code, spec]))
      const replies = [...app.container.querySelectorAll<HTMLElement>('li[data-role="assistant"]')].map(
        (li) => toSpec.get(Number(li.dataset.requestId)) ?? -1,
      )
      return { active: (list as { value?: unknown } | undefined)?.value, replies }
    },
    capture: (app) => ({ html: app.container.innerHTML }),
  }
}
