---
name: everyscene
description: Find race conditions and impossible states in frontend code by model-checking a TLA+ spec with everystate, then replaying the counterexample against the real UI with controlled async timing and reporting it as a storyboard. Use when asked to find state, ordering or stale-response bugs in UI code, to check a fix, or to turn a model-checker counterexample into a failing test.
---

# everyscene

A model check proves a design. It doesn't prove the code follows it. Your job is to close that gap:
find the bug in a spec, then show it happening in the real UI, step by step.

## 1. Find the flow

Look for state that changes over time where async work can finish in a different order than it
started: requests and replies, sockets, timers, optimistic updates, selection that changes while
work is in flight. Ask: *what must always be true on screen?* Write the answer as one sentence, for
example "a reply only appears in the conversation that asked for it."

## 2. Model it

Write a small `.tla` spec with:

- Variables for what the code holds (`active`, `pending`, `transcript`), with names you can find in the code.
- One action per thing that happens: a user act (`Submit`, `Select`) or a completion (`Deliver`).
  Model completions as separate actions so the checker can reorder them.
- **An `event` variable recording each action and its arguments**: `event' = <<"Deliver", r>>`.
  Without it, a counterexample can't be replayed.
- Your sentence from step 1 as an `INVARIANT`.
- The smallest bounds that can show the bug: two conversations, two requests.

Model what the code *does*, including the suspected bug, not what it should do. Put the fix behind
a `CONSTANT` (see `examples/spec/Chat.tla`) so the same spec checks both.

```sh
npx everyscene check Spec.tla                        # violation: prints and saves the counterexample
npx everyscene check Spec.tla --config SpecFixed.cfg # the fix: should pass
```

If the buggy config passes, the model is missing the bug. Check that every completion is its own
action and the invariant can actually fail. A deliberately broken config is a good check against
an invariant that can never be false.

## 3. Gate the async work

Wrap each completion the spec models in a gate, keyed so the adapter can name it:

```ts
gates.hold(`reply:${requestId}`, () => fetchReply(prompt)).then((text) => deliver(requestId, text))
```

App code imports `createGates` from `"everyscene"`, which is browser-safe. Production code takes `createGates({ mode: "passthrough" })`. Effect UI needs no gates: pending
Commands already wait in a `Story` until the test resolves them.

## 4. Write the adapter

```ts
const adapter: Adapter<Ctx> = {
  name: "React",
  setup: () => mountAppWithHeldGates(),
  actions: { Submit, Select, Deliver },  // one per spec action, called with the event's arguments
  scene: (specState) => ({ ... }),        // what the user should see, derived from the spec
  observe: (app) => ({ ... }),            // what the user does see, read from the UI
  capture: (app) => ({ html: app.container.innerHTML }),
}
```

- Drive the app as a user or agent would: real clicks or typing, or UI SDK's `agent.act`. Calling store methods directly skips the code you're testing.
- Keep `scene` and `observe` the same shape, and limited to what's visible.
- The spec picks its own ids, and so does the code. Map between them in the adapter context.

## 5. Replay and report

```ts
import { check, formatReport, replay, writeStoryboard } from "everyscene/node"

const report = await replay(await check({ spec }), adapter)
await writeStoryboard(".everyscene/bug.html", report, { css })
expect(report.status, formatReport(report)).toBe("reproduced")
```

- `reproduced`: the code has the bug. Report the steps in the code's words ("ask in Deploy plan,
  switch to Billing question, the reply lands there"), name the line that causes it, and attach the
  storyboard.
- `diverged`: read the step where it diverged. If the action threw, fix the adapter. If the scene
  differs, either the code doesn't have the bug or the spec doesn't describe the code. Say which,
  with evidence. Don't adjust the scene until it matches.

After fixing the code, keep both tests: the bug's counterexample should now diverge at the
completion step, and the fixed config should pass the model check.

## 6. Check the fix against the whole spec

A diverged counterexample shows the fixed code no longer takes one bad path. To check that it
follows the fixed spec everywhere the spec reaches, explore every transition:

```ts
const report = await explore(await stateGraph({ spec, config: "SpecFixed.cfg" }), adapter)
expect(report.failures, formatExplore(report)).toEqual([])
```

Each failure is a behaviour the spec allows where the app shows something else. Treat the shortest
one like a counterexample: it's either a code bug (often one no invariant mentions, such as a lost
reply) or a place where the spec doesn't describe the code.

## 7. Keep the spec honest

Record a real run with `createRecorder()` at the places where each action takes effect, and check
it with `conform({ spec, config, trace })`. A run that doesn't conform means the spec has drifted
from the code.

## Don't

- Don't call a passing model check proof that the code works, or a reproduced replay proof that no
  other schedule fails.
- Don't widen bounds until the check takes minutes. Small bounds find most bugs.
- Don't add sleeps or retries to make a replay pass. Each gate release is deterministic. If it
  isn't, something outside the gates is moving.
