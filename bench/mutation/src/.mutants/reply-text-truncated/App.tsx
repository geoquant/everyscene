import { conversations, type ChatStore } from "./chat-core.ts"
import { useState, useSyncExternalStore, type FormEvent } from "react"

export function App({ store }: { store: ChatStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getState)
  const [draft, setDraft] = useState("")
  const messages = state.transcripts[state.active]

  const send = (event: FormEvent) => {
    event.preventDefault()
    if (!draft.trim()) return
    store.submit(draft.trim())
    setDraft("")
  }

  return (
    <div className="chat">
      <nav aria-label="Conversations">
        {conversations.map((conversation) => (
          <button
            key={conversation.id}
            type="button"
            data-conversation={conversation.id}
            aria-current={conversation.id === state.active ? "page" : undefined}
            onClick={() => store.select(conversation.id)}
          >
            {conversation.title}
          </button>
        ))}
      </nav>
      <main>
        <section aria-label="Transcript" aria-live="polite">
          {messages.length === 0 ? (
            <p className="empty">No messages yet.</p>
          ) : (
            <ol>
              {messages.map((message) => (
                <li key={`${message.role}-${message.requestId}`} data-role={message.role} data-request-id={message.requestId}>
                  {message.role === "assistant" ? message.text.slice(0, 12) : message.text}
                </li>
              ))}
            </ol>
          )}
          {state.pending.length > 0 && <p className="thinking">Thinking…</p>}
        </section>
        <form onSubmit={send}>
          <label htmlFor="message">Message</label>
          <textarea id="message" value={draft} onChange={(event) => setDraft(event.target.value)} rows={2} />
          <button type="submit">Send</button>
        </form>
      </main>
    </div>
  )
}
