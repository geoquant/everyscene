import { conversations, type ChatStore, type Conversation } from "@everyscene-examples/chat-core"
import { Button } from "@ui-sdk/react/button"
import { Listbox, ListboxItem } from "@ui-sdk/react/listbox"
import { Textarea } from "@ui-sdk/react/textarea"
import { useSyncExternalStore } from "react"

/**
 * The same chat, built from UI SDK behaviors. Every control here is visible to UI SDK's agent
 * bridge, so the replay drives it through `agent.act` instead of the DOM.
 */
export function App({ store }: { store: ChatStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getState)
  const messages = state.transcripts[state.active]

  return (
    <div className="chat">
      <nav>
        <Listbox
          aria-label="Conversations"
          value={state.active}
          onValueChange={(value) => {
            if (value) store.select(value as Conversation)
          }}
        >
          {conversations.map((conversation) => (
            <ListboxItem key={conversation.id} value={conversation.id}>
              {conversation.title}
            </ListboxItem>
          ))}
        </Listbox>
      </nav>
      <main>
        <section aria-label="Transcript" aria-live="polite">
          {messages.length === 0 ? (
            <p className="empty">No messages yet.</p>
          ) : (
            <ol>
              {messages.map((message) => (
                <li key={`${message.role}-${message.requestId}`} data-role={message.role} data-request-id={message.requestId}>
                  {message.text}
                </li>
              ))}
            </ol>
          )}
          {state.pending.length > 0 && <p className="thinking">Thinking…</p>}
        </section>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const prompt = String(new FormData(form).get("message") ?? "").trim()
            if (!prompt) return
            store.submit(prompt)
            form.reset()
          }}
        >
          <Textarea aria-label="Message" name="message" rows={2} />
          <Button type="submit">Send</Button>
        </form>
      </main>
    </div>
  )
}
