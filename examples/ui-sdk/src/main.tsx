import { createChatStore } from "@everyscene-examples/chat-core"
import { createAgent } from "@ui-sdk/react/agent"
import { createGates } from "everyscene"
import { createRoot } from "react-dom/client"
import { App } from "./App.tsx"
import "./styles.css"

// The agent bridge, on window so you can drive the app from the console the way an agent would:
//   await agent.act({ steps: [{ ref: "Message", action: "setValue", args: ["Hi"] }, { ref: "Send", action: "press" }] })
//   await agent.act({ steps: [{ ref: "Conversations", action: "setValue", args: ["b"] }] })
const agent = createAgent()
Object.assign(window, { agent })

const gates = createGates({ mode: "passthrough" })
const store = createChatStore({
  gates,
  reply: (prompt) =>
    new Promise((done) => setTimeout(() => done(`Here's what I found about “${prompt}”.`), 1500 + Math.random() * 1500)),
})

createRoot(document.getElementById("root")!).render(<App store={store} />)
