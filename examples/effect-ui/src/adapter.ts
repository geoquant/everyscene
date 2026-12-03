import { Story } from "@effect/ui/testing"
import type { Adapter } from "everyscene"
import { Chat, ChatMessage, FetchReply, type Conversation } from "./Chat.ts"

type Steps = Story.Steps<typeof Chat>

interface Context {
  readonly story: Steps
  readonly requestIds: Map<number, number>
}

/**
 * Drives the Effect UI Component through a Story: messages go straight to `update`, and the
 * reply Commands stay pending until the counterexample resolves them. Effect UI already treats
 * async work as values the test settles, so no gates are needed here.
 */
export function effectUiAdapter(staleGuard: "active-request" | "owner" = "active-request"): Adapter<Context> {
  return {
    name: `Effect UI Story (${staleGuard} guard)`,
    setup: () => ({ story: Story.start(Chat, { staleGuard }), requestIds: new Map() }),
    actions: {
      Submit(app, specRequest: number) {
        const requestId = app.story.model.nextRequestId
        app.story.send(ChatMessage.SubmittedPrompt({ prompt: "Is the deploy safe?" })).keepPending(FetchReply)
        app.requestIds.set(specRequest, requestId)
      },
      Select(app, conversation: Conversation) {
        app.story.send(ChatMessage.ClickedConversation({ conversation }))
      },
      Deliver(app, specRequest: number) {
        const requestId = app.requestIds.get(specRequest)
        const run = app.story.pending.find(
          (pending) => pending.command.name === FetchReply.name && (pending.command.args as { requestId: number }).requestId === requestId,
        )
        if (!run) throw new Error(`No FetchReply is running for request ${requestId}`)
        const args = run.command.args as { requestId: number; prompt: string }
        app.story.resolve(FetchReply.make(args), ChatMessage.SucceededFetchReply({ requestId: args.requestId, text: "Reply" }))
      },
    },
    scene: (state) => {
      const active = state.active as Conversation
      const transcript = state.transcript as Record<Conversation, number[]>
      return { active, replies: transcript[active] }
    },
    observe(app) {
      const toSpec = new Map([...app.requestIds].map(([spec, code]) => [code, spec]))
      const { active, transcripts } = app.story.model
      return {
        active,
        replies: transcripts[active].filter((entry) => entry.role === "assistant").map((entry) => toSpec.get(entry.requestId) ?? -1),
      }
    },
    capture: (app) => ({ text: JSON.stringify(app.story.model, null, 2) }),
  }
}
