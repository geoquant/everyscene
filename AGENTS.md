# everyscene

Replay model-checker counterexamples (everystate / TLA+) against real frontend code.

- `packages/everyscene`: the library and CLI. Plain TypeScript, Node 22+, only dependency is `everystate`.
- `examples/spec`: `Chat.tla` and its two configs, shared by every example.
- `examples/chat-core`: the framework-agnostic chat store used by the React and UI SDK examples.
- `examples/{react,ui-sdk,effect-ui}`: the same bug and fix in three frameworks.
- `skills/everyscene/SKILL.md`: the agent workflow. Keep it in step with the API.

## Commands

```sh
pnpm install
pnpm build       # builds packages/everyscene (examples import its dist)
pnpm test        # builds, then runs every package's tests
pnpm typecheck
```

## Conventions

- Tests follow Arrange / Act / Assert with those comments.
- Each example tests both directions: the shipped code reproduces the counterexample, and the fixed code diverges at `Deliver(1)`.
- Effect UI comes from a pkg.pr.new snapshot pinned to a commit (`@effect/ui@9a74c82`); bump the SHA to update. Read `node_modules/@effect/ui/AGENTS.md` before changing that example.
- UI SDK docs ship in `node_modules/@ui-sdk/react/docs`. The agent bridge is in `agents.md`.
