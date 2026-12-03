import { createChatStore, type ChatStoreOptions, type Conversation } from "@everyscene-examples/chat-core"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { createGates, type Adapter, type Gates } from "everyscene"
import { App } from "./App.tsx"

interface Context {
  readonly gates: Gates
  readonly container: HTMLElement
  /** The spec picks request ids; the app numbers its own. */
  readonly requestIds: Map<number, number>
}

/**
 * Drives the React app the way a person does: type, click Send, click a conversation.
 * Replies wait at a gate until the counterexample delivers them.
 */
export function reactAdapter(options: Pick<ChatStoreOptions, "staleGuard"> = {}): Adapter<Context> {
  return {
    name: `React (${options.staleGuard ?? "active-request"} guard)`,
    setup() {
      const gates = createGates()
      const store = createChatStore({ gates, ...options })
      const { container } = render(<App store={store} />)
      return { gates, container, requestIds: new Map() }
    },
    teardown: () => cleanup(),
    actions: {
      Submit(app, specRequest: number) {
        fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Is the deploy safe?" } })
        fireEvent.click(screen.getByRole("button", { name: "Send" }))
        app.requestIds.set(specRequest, app.requestIds.size + 1)
      },
      Select(_app, conversation: Conversation) {
        const nav = screen.getByRole("navigation", { name: "Conversations" })
        const button = within(nav).getAllByRole("button").find((el) => el.dataset.conversation === conversation)
        if (!button) throw new Error(`No conversation ${conversation}`)
        fireEvent.click(button)
      },
      async Deliver(app, specRequest: number) {
        await act(() => app.gates.release(`reply:${app.requestIds.get(specRequest)}`))
      },
    },
    // What a person can see: which conversation is open and which replies it shows.
    scene: (state) => {
      const active = state.active as Conversation
      const transcript = state.transcript as Record<Conversation, number[]>
      return { active, replies: transcript[active] }
    },
    observe(app) {
      const toSpec = new Map([...app.requestIds].map(([spec, code]) => [code, spec]))
      const current = app.container.querySelector<HTMLElement>('[aria-current="page"]')
      const replies = [...app.container.querySelectorAll<HTMLElement>('li[data-role="assistant"]')].map(
        (li) => toSpec.get(Number(li.dataset.requestId)) ?? -1,
      )
      return { active: current?.dataset.conversation, replies }
    },
    capture: (app) => ({ html: app.container.innerHTML }),
  }
}
