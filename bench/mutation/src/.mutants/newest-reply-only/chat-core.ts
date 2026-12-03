import type { Gates, Recorder } from "everyscene"

/**
 * A small chat store with a real bug, shared by the React and UI SDK examples.
 *
 * Selecting a conversation forgets the request in flight (`activeRequestId = null`), and the stale
 * check only rejects a reply when a request is active. So a reply that arrives after the user
 * switches conversations is appended to the conversation they switched to.
 * `examples/spec/Chat.tla` models exactly this, and everystate finds it in four steps.
 */
export type Conversation = "a" | "b"

export interface Message {
  readonly role: "user" | "assistant"
  readonly requestId: number
  readonly text: string
}

export interface ChatState {
  readonly active: Conversation
  readonly activeRequestId: number | null
  readonly transcripts: Readonly<Record<Conversation, ReadonlyArray<Message>>>
  readonly pending: ReadonlyArray<number>
}

export interface ChatStore {
  getState(): ChatState
  subscribe(listener: () => void): () => void
  submit(prompt: string): number
  select(conversation: Conversation): void
}

export interface ChatStoreOptions {
  /** Where replies come from. Wrap it in gates so a test decides when each reply arrives. */
  readonly gates: Gates
  /**
   * `active-request`: the shipped behaviour, which has the bug.
   * `owner`: drop a reply unless it belongs to the conversation on screen. The fix.
   */
  readonly staleGuard?: "active-request" | "owner"
  /** Records each step in the spec's names for `everystate conform`. */
  readonly recorder?: Recorder
  readonly reply?: (prompt: string, requestId: number) => string | Promise<string>
}

export const conversations: ReadonlyArray<{ id: Conversation; title: string }> = [
  { id: "a", title: "Deploy plan" },
  { id: "b", title: "Billing question" },
]

export function createChatStore(options: ChatStoreOptions): ChatStore {
  const guard = options.staleGuard ?? "active-request"
  const reply = options.reply ?? ((prompt: string) => `Here's what I found about “${prompt}”.`)
  const owner = new Map<number, Conversation>()
  const listeners = new Set<() => void>()
  let nextRequestId = 1
  let state: ChatState = {
    active: "a",
    activeRequestId: null,
    transcripts: { a: [], b: [] },
    pending: [],
  }

  const set = (next: ChatState) => {
    state = next
    for (const listener of listeners) listener()
  }

  const isStale = (requestId: number): boolean =>
    guard === "owner"
      ? owner.get(requestId) !== state.active || requestId !== nextRequestId - 1
      : state.activeRequestId !== null && requestId !== state.activeRequestId

  const assistantIds = (conversation: Conversation) =>
    state.transcripts[conversation].filter((m) => m.role === "assistant").map((m) => m.requestId)

  const deliver = (requestId: number, text: string) => {
    const pending = state.pending.filter((id) => id !== requestId)
    if (isStale(requestId)) {
      set({ ...state, pending })
    } else {
      const active = state.active
      set({
        ...state,
        pending,
        transcripts: {
          ...state.transcripts,
          [active]: [...state.transcripts[active], { role: "assistant", requestId, text }],
        },
      })
    }
    options.recorder?.observe("Deliver", { transcript: { a: assistantIds("a"), b: assistantIds("b") } }, [requestId])
  }

  options.recorder?.observe(null, { active: state.active, transcript: { a: [], b: [] } })

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    submit(prompt) {
      const requestId = nextRequestId++
      const conversation = state.active
      owner.set(requestId, conversation)
      set({
        ...state,
        activeRequestId: requestId,
        pending: [...state.pending, requestId],
        transcripts: {
          ...state.transcripts,
          [conversation]: [...state.transcripts[conversation], { role: "user", requestId, text: prompt }],
        },
      })
      options.recorder?.observe("Submit", { active: conversation }, [requestId])
      void options.gates
        .hold(`reply:${requestId}`, () => reply(prompt, requestId))
        .then((text) => deliver(requestId, text))
      return requestId
    },
    select(conversation) {
      if (conversation === state.active) return
      // The bug: switching forgets the request in flight instead of remembering who owns it.
      set({ ...state, active: conversation, activeRequestId: null })
      options.recorder?.observe("Select", { active: conversation }, [conversation])
    },
  }
}
