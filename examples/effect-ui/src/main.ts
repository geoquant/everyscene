import { BrowserHost } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { Chat } from "./Chat.ts"
import "./styles.css"

// Replies take 1.5–3 s. Ask, then switch conversations before the reply lands to see the bug.
const Main = BrowserHost.mount(Chat, { staleGuard: "active-request" }, document.getElementById("app")!)

Layer.launch(Main).pipe(Effect.runFork)
