# Chat.tla

Two conversations, two requests. `Submit(r)` sends request `r` from the open conversation,
`Select(c)` opens conversation `c`, and `Deliver(r)` is the reply arriving, at any time after it
was sent.

`NoCrossTalk`: every reply in a transcript belongs to that transcript's conversation.

- `Chat.cfg` (`Fixed = FALSE`) is the shipped behaviour. Selecting a conversation forgets the request in flight, so a late reply is taken as current. It fails in 4 steps.
- `ChatFixed.cfg` (`Fixed = TRUE`) drops a reply unless its request belongs to the open conversation. It passes in 231 distinct states.

Each step records `event = <<action, args...>>` so everyscene can replay it.
