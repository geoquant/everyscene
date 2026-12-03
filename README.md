# everyscene

Replay model-checker counterexamples in your real UI.

[everystate](https://github.com/mattzcarey/everystate) checks every reachable state of a TLA+ spec and hands you the steps that break it. A pass shows the design is sound, not that your code follows it. everyscene takes those steps, plays them against the running frontend with async timing under your control, and shows you each one as a frame of the real UI.

![A storyboard of the counterexample: the reply to "Deploy plan" lands in "Billing question"](docs/storyboard.png)

```text
REPRODUCED  NoCrossTalk on React (active-request guard)
  ✓  0  Init
  ✓  1  Submit(1)
  ✓  2  Select("b")
  ✓  3  Deliver(1)
  The app followed all 4 steps and ended in the state the spec forbids.
```

> Public preview. The API will change.

## The loop

1. **Check the design.** Write a small spec of the part of your app that has state and timing. Run `everyscene check Spec.tla` to get the shortest counterexample.
2. **Replay it in the app.** `replay(counterexample, adapter)` runs each step against the real code: it clicks, types or calls an agent bridge, and releases held network replies in the order the counterexample gives. After each step it compares what the spec says with what the UI shows. The result is `reproduced` (the bug is in your code) or `diverged` at the step where the code behaves differently.
3. **Look at it.** `writeStoryboard()` writes one HTML page: each step, the UI at that moment, and any difference.
4. **Keep it honest.** Record real runs with `createRecorder()` and check them with `conform()` (everystate's trace conformance), so the spec can't quietly drift away from the code.

## Install

```sh
npm install -D everyscene
```

everyscene runs everystate's native binary, which comes with the `everystate` package. No Java is needed.

## Example

`examples/spec/Chat.tla` models a chat with two conversations. A reply that comes back after the user switches conversations must not appear in the one they switched to:

```tla
NoCrossTalk == \A c \in Convs : \A i \in 1..Len(transcript[c]) : owner[transcript[c][i]] = c
```

```sh
$ npx everyscene check examples/spec/Chat.tla
✗ Chat.tla: invariant NoCrossTalk in 4 states

 0  Init
 1  Submit(1)
 2  Select("b")
 3  Deliver(1)
```

An adapter connects the spec's actions and variables to one app:

```tsx
import { createGates, type Adapter } from "everyscene"
import { check, replay, writeStoryboard } from "everyscene/node"

const adapter: Adapter<App> = {
  name: "React",
  setup() {
    const gates = createGates()               // replies wait here until the replay releases them
    const store = createChatStore({ gates })
    return { gates, ...render(<Chat store={store} />) }
  },
  actions: {
    Submit: () => { type("Message", "Is the deploy safe?"); click("Send") },
    Select: (_app, conversation) => click(conversation),
    Deliver: (app, request) => act(() => app.gates.release(`reply:${request}`)),
  },
  // Both sides as the user sees them: which conversation is open, which replies it shows.
  scene: (state) => ({ active: state.active, replies: state.transcript[state.active] }),
  observe: (app) => ({ active: currentConversation(app), replies: visibleReplies(app) }),
  capture: (app) => ({ html: app.container.innerHTML }),
}

const report = await replay(await check({ spec: "Chat.tla" }), adapter)
await writeStoryboard(".everyscene/chat.html", report)
expect(report.status).toBe("reproduced")
```

In the app, wrap each piece of async work the spec models in a gate:

```ts
gates.hold(`reply:${requestId}`, () => fetchReply(prompt)).then((text) => deliver(requestId, text))
```

In production, use `createGates({ mode: "passthrough" })` and `hold` runs the work straight away.

## Does it add anything?

A model check reads the spec, never the code, so everystate can't tell you whether your app follows a design it has proved. everyscene has two ways to check that:

- **Counterexample replay**: does the bug the checker found actually happen in this code?
- **`explore`**: take the spec that *passes*, walk a tour of every transition it allows (171 behaviours covering all 401 transitions of `Chat.tla`), replay each against the real app, and report the shortest place where the app disagrees.

[`bench/mutation`](bench/mutation/RESULTS.md) measures this. It injects 7 plausible bugs into the fixed React chat and runs four detectors on each:

| | everystate | Conventional tests | Counterexample replay | everyscene explore |
| --- | --- | --- | --- | --- |
| Bugs caught | 0/7 | 2/7 | 4/7 | **6/7** |
| False alarms on the unmutated app | 0 | 0 | 0 | 0 |

`explore` also found a second bug in the shipped code that no invariant asked about. When two messages are in flight in one conversation, the reply to the first is dropped as stale (`Submit(2) → Submit(1) → Deliver(2)`: the spec shows reply 2, the app shows nothing). `NoCrossTalk` can't see a lost reply, so the model check of the buggy spec never reported it. Against the fixed spec as oracle, the disagreement shows up anyway.

What it missed: a view that truncates reply text. The scene compares which replies are shown, not their text, and the conventional tests did catch it. explore checks only what the scene compares and only within the spec's bounds. It complements example tests rather than replacing them.

Caveats: one app, seven mutants written by the same people who wrote the detectors and the baseline suite. An independent set of mutants and tests would be stronger evidence. `pnpm bench` regenerates the table, and CI fails if it changes.

## The same bug in three frameworks

Each example in [`examples/`](examples) has the same bug, the same spec, and a fix (guard replies by the conversation that owns them). Each test checks both that the bug reproduces and that the fixed code diverges at `Deliver(1)`.

| Example | How the replay drives the app |
| --- | --- |
| [`react`](examples/react) | Real clicks and typing with Testing Library, replies held at gates. |
| [`ui-sdk`](examples/ui-sdk) | [UI SDK](https://ui-sdk.dev)'s agent bridge: the same `agent.act` calls an AI agent makes. If the replay reproduces the bug, an agent using your app can hit it too. |
| [`effect-ui`](examples/effect-ui) | An [Effect UI](https://ui.effect.website) `Story`: messages go straight to `update`, and reply Commands stay pending until the replay resolves them. The test also runs Effect UI's own `Story.explore`, which finds the same four-step failure on its own. |

```sh
pnpm install
pnpm test                                     # core and all three examples
pnpm --filter @everyscene-examples/react dev  # try the bug by hand: ask, then switch conversations
```

## API

`everyscene` runs anywhere, including in your app bundle. `everyscene/node` adds the parts that need Node (`check`, `conform`, `stateGraph`, `writeStoryboard`) and re-exports the rest. Import it in tests.

| Export | What it does |
| --- | --- |
| `check({ spec, config? })` | Model-checks with everystate. Resolves with `{ status, name, steps }`, each step `{ action, params, state }`. |
| `replay(result, adapter)` | Runs the counterexample against the app. Resolves with `{ status: "reproduced" \| "diverged", divergedAt?, steps }`. |
| `stateGraph({ spec, config })` | Every reachable state and transition of a passing spec (`everystate -dump`). |
| `explore(graph, adapter)` | Replays a tour of every transition against the app. Resolves with the disagreements, shortest first. `formatExplore` summarises it. |
| `createGates({ mode? })` | `hold(key, work)`, `release(key)`, `fail(key, error)`, `pending()`. Puts async ordering in the test's hands. |
| `writeStoryboard(path, report, { css? })` | Writes the HTML storyboard. `renderStoryboard` returns it as a string. |
| `createRecorder()` | `observe(action, state, params)` in the code; `lines()` or `toJsonl()` for conform. |
| `conform({ spec, trace })` | `everystate conform`: is the recorded run a behaviour of the spec? |
| `formatReport(report)` | A text summary for test failures and agents. |

### Action arguments

TLC counterexamples name each action but not its arguments. To be replayable, a spec records them in a variable named `event` (configurable with `eventVariable`):

```tla
Deliver(r) == /\ ...
              /\ event' = <<"Deliver", r>>
```

## For agents

[`skills/everyscene`](skills/everyscene/SKILL.md) teaches a coding agent the whole loop: find a stateful flow, model it, check it, write the adapter, replay, and report the bug with its storyboard. Copy it into your agent's skills directory. It works best alongside everystate's [formal-verification skill](https://github.com/mattzcarey/everystate/tree/main/skills/formal-verification).

## What a replay does and doesn't show

- A `reproduced` replay means the code reaches the state the spec forbids under that exact schedule. It says nothing about other schedules: that's what the model check is for.
- A `diverged` replay means the code didn't follow the counterexample. Either the bug is fixed, or the adapter or spec doesn't describe the code. Read the step where it diverged.
- Gates control only the work you wrap in them. Timers, other network calls, and framework scheduling outside the gates aren't controlled.
- The scene compares only what you put in it. Keep it to what a user can see.

## License

MIT
