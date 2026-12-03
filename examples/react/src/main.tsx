import { createChatStore } from "@everyscene-examples/chat-core"
import { createGates } from "everyscene"
import { createRoot } from "react-dom/client"
import { App } from "./App.tsx"
import "./styles.css"

// In the browser, replies arrive after a short, random delay. Switch conversations while one is
// on its way to see the bug by hand.
const gates = createGates({ mode: "passthrough" })
const store = createChatStore({
  gates,
  reply: (prompt) =>
    new Promise((done) => setTimeout(() => done(`Here's what I found about “${prompt}”.`), 1500 + Math.random() * 1500)),
})

createRoot(document.getElementById("root")!).render(<App store={store} />)
