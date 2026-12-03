/**
 * Plausible bugs injected into the *fixed* chat (owner guard). Each is a small edit to the real
 * source, of a kind people and agents make while working on async UI. `find` must match the
 * source exactly once, so a mutant can't silently stop applying when the code changes.
 */
export interface Mutant {
  readonly id: string
  readonly file: "store" | "view"
  readonly summary: string
  readonly find: string
  readonly replace: string
}

export const mutants: ReadonlyArray<Mutant> = [
  {
    id: "guard-reverted",
    file: "store",
    summary: "The original bug comes back: a reply is stale only if a newer request is active.",
    find: 'guard === "owner"',
    replace: "false",
  },
  {
    id: "newest-reply-only",
    file: "store",
    summary: "An over-correction: also drop any reply that isn't for the newest request.",
    find: "? owner.get(requestId) !== state.active",
    replace: "? owner.get(requestId) !== state.active || requestId !== nextRequestId - 1",
  },
  {
    id: "owner-set-late",
    file: "store",
    summary: "Ownership is recorded when the reply is fetched, not when the prompt is sent.",
    find: "      owner.set(requestId, conversation)\n",
    replace: "",
  },
  {
    id: "stale-drop-keeps-pending",
    file: "store",
    summary: "Dropping a stale reply forgets to clear it from pending, so Thinking… never ends.",
    find: "      set({ ...state, pending })\n",
    replace: "      set({ ...state })\n",
  },
  {
    id: "switch-clears-pending",
    file: "store",
    summary: "Switching conversations resets the loading state while replies are still on the way.",
    find: "set({ ...state, active: conversation, activeRequestId: null })",
    replace: "set({ ...state, active: conversation, activeRequestId: null, pending: [] })",
  },
  {
    id: "memo-missing-dependency",
    file: "view",
    summary: "The transcript is memoised on transcripts only, so switching shows the old one.",
    find: "  const messages = state.transcripts[state.active]\n",
    replace: "  const messages = useMemo(() => state.transcripts[state.active], [state.transcripts])\n",
  },
  {
    id: "reply-text-truncated",
    file: "view",
    summary: "Replies render only their first 12 characters.",
    find: "                  {message.text}\n",
    replace: '                  {message.role === "assistant" ? message.text.slice(0, 12) : message.text}\n',
  },
]

/** `owner-set-late` also has to record ownership somewhere: when the reply is fetched. */
export const extraEdits: Readonly<Record<string, ReadonlyArray<{ find: string; replace: string }>>> = {
  "owner-set-late": [
    {
      find: "        .hold(`reply:${requestId}`, () => reply(prompt, requestId))\n",
      replace:
        "        .hold(`reply:${requestId}`, () => {\n          owner.set(requestId, state.active)\n          return reply(prompt, requestId)\n        })\n",
    },
  ],
  "memo-missing-dependency": [
    {
      find: 'import { useState, useSyncExternalStore, type FormEvent } from "react"',
      replace: 'import { useMemo, useState, useSyncExternalStore, type FormEvent } from "react"',
    },
  ],
}

export function applyEdit(source: string, find: string, replace: string, label: string): string {
  const count = source.split(find).length - 1
  if (count !== 1) throw new Error(`Mutant ${label}: expected one match for ${JSON.stringify(find)}, found ${count}`)
  return source.replace(find, replace)
}
