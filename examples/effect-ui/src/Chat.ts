import { Command, UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Effect, Schema } from "effect"

/**
 * The same chat as an Effect UI Component. The bug is the same too: `ClickedConversation` forgets
 * the request in flight, and `SucceededFetchReply` only drops a reply when a request is active.
 * With `staleGuard: "owner"` a reply is dropped unless it belongs to the open conversation.
 */
const Conversation = Schema.Literals(["a", "b"])
export type Conversation = typeof Conversation.Type

const ChatEntry = Schema.Struct({
  role: Schema.Literals(["user", "assistant"]),
  requestId: Schema.Number,
  text: Schema.String,
})

export const ChatMessage = UiSchema.TaggedEnum({
  ClickedConversation: { conversation: Conversation },
  SubmittedPrompt: { prompt: Schema.String },
  SucceededFetchReply: { requestId: Schema.Number, text: Schema.String },
})

export const FetchReply = Command.make(
  "chat/FetchReply",
  { args: { requestId: Schema.Number, prompt: Schema.String }, mode: "concurrent" },
  ({ requestId, prompt }) =>
    Effect.sleep(`${1500 + Math.round(Math.random() * 1500)} millis`).pipe(
      Effect.as(ChatMessage.SucceededFetchReply({ requestId, text: `Here's what I found about “${prompt}”.` })),
    ),
)

export const conversations: ReadonlyArray<{ id: Conversation; title: string }> = [
  { id: "a", title: "Deploy plan" },
  { id: "b", title: "Billing question" },
]

export const Chat = Html.component({
  name: "Chat",
  props: Schema.Struct({ staleGuard: Schema.Literals(["active-request", "owner"]) }),
  model: Schema.Struct({
    active: Conversation,
    activeRequestId: Schema.NullOr(Schema.Number),
    nextRequestId: Schema.Number,
    owner: Schema.Array(Schema.Struct({ requestId: Schema.Number, conversation: Conversation })),
    transcripts: Schema.Struct({ a: Schema.Array(ChatEntry), b: Schema.Array(ChatEntry) }),
  }),
  message: ChatMessage,
}).make({
  init: () => ({
    active: "a" as const,
    activeRequestId: null,
    nextRequestId: 1,
    owner: [],
    transcripts: { a: [], b: [] },
  }),
  update: {
    ClickedConversation: ($, { conversation }) =>
      conversation === $.model.active
        ? $.model
        : // The bug: switching forgets the request in flight.
          $.evolve({ active: () => conversation, activeRequestId: () => null }),
    SubmittedPrompt: ($, { prompt }) => {
      const requestId = $.model.nextRequestId
      const active = $.model.active
      return $.evolve({
        nextRequestId: (id) => id + 1,
        activeRequestId: () => requestId,
        owner: (owner) => [...owner, { requestId, conversation: active }],
        transcripts: (t) => ({ ...t, [active]: [...t[active], { role: "user" as const, requestId, text: prompt }] }),
      }).run(FetchReply.make({ requestId, prompt }))
    },
    SucceededFetchReply: ($, { requestId, text }) => {
      const model = $.model
      const stale =
        $.props.staleGuard === "owner"
          ? model.owner.find((entry) => entry.requestId === requestId)?.conversation !== model.active
          : model.activeRequestId !== null && requestId !== model.activeRequestId
      if (stale) return model
      return $.evolve({
        transcripts: (t) => ({
          ...t,
          [model.active]: [...t[model.active], { role: "assistant" as const, requestId, text }],
        }),
      })
    },
  },
  view: (h, model) =>
    h.div.class("chat").children(
      h.nav.attr("aria-label", "Conversations").children(
        ...conversations.map((conversation) =>
          h.button
            .attr("type", "button")
            .attr("aria-current", conversation.id === model.active ? "page" : undefined)
            .on("click", ChatMessage.ClickedConversation({ conversation: conversation.id }))
            .children(conversation.title),
        ),
      ),
      h.main.children(
        h.section.attr("aria-label", "Transcript").children(
          model.transcripts[model.active].length === 0
            ? h.p.class("empty").children("No messages yet.")
            : h.ol.children(
                ...model.transcripts[model.active].map((entry) =>
                  h.li.attr("data-role", entry.role).children(entry.text),
                ),
              ),
          h.isRunning(FetchReply) ? h.p.class("thinking").children("Thinking…") : null,
        ),
        h.button
          .attr("type", "button")
          .on("click", ChatMessage.SubmittedPrompt({ prompt: "Is the deploy safe?" }))
          .children("Ask “Is the deploy safe?”"),
      ),
    ),
})
