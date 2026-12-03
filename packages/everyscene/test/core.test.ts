import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import {
  check,
  conform,
  createGates,
  createRecorder,
  explore,
  parseTlaValue,
  stateGraph,
  transitionTour,
  renderStoryboard,
  replay,
  type Adapter,
} from "../src/node.ts"

const spec = fileURLToPath(new URL("../../../examples/spec/Chat.tla", import.meta.url))
const fixedConfig = fileURLToPath(new URL("../../../examples/spec/ChatFixed.cfg", import.meta.url))

// A tiny chat with the same bug as the spec, and no UI: enough to test replay itself.
const buggyChat = (guard: "active-request" | "owner"): Adapter<{
  active: string
  activeRequest: number
  owner: Map<number, string>
  transcript: Record<string, number[]>
  gates: ReturnType<typeof createGates>
}> => ({
  name: `memory (${guard})`,
  setup: () => ({ active: "a", activeRequest: 0, owner: new Map(), transcript: { a: [], b: [] }, gates: createGates() }),
  actions: {
    Submit(app, request: number) {
      app.owner.set(request, app.active)
      app.activeRequest = request
      void app.gates.hold(`reply:${request}`, () => {
        const stale = guard === "owner" ? app.owner.get(request) !== app.active : app.activeRequest !== 0 && request !== app.activeRequest
        if (!stale) app.transcript[app.active]!.push(request)
      })
    },
    Select(app, conversation: string) {
      app.active = conversation
      app.activeRequest = 0
    },
    Deliver: (app, request: number) => app.gates.release(`reply:${request}`),
  },
  scene: (state) => ({ active: state.active, transcript: state.transcript }),
  observe: (app) => ({ active: app.active, transcript: app.transcript }),
})


describe("parseTlaValue", () => {
  it("parses the values TLC prints", () => {
    // Arrange
    const printed = '[a |-> <<>>, b |-> <<1, 2>>, ok |-> TRUE, who |-> "x", set |-> {1, 2}, fn |-> (1 :> "a" @@ 2 :> "b")]'

    // Act
    const value = parseTlaValue(printed)

    // Assert
    expect(value).toEqual({ a: [], b: [1, 2], ok: true, who: "x", set: [1, 2], fn: { "1": "a", "2": "b" } })
  })
})

describe("check", () => {
  it("returns the counterexample with each action's arguments", async () => {
    // Arrange
    const options = { spec }

    // Act
    const result = await check(options)

    // Assert
    expect(result.status).toBe("invariant")
    expect(result.name).toBe("NoCrossTalk")
    expect(result.steps.map((step) => [step.action, ...step.params])).toEqual([
      [null],
      ["Submit", 1],
      ["Select", "b"],
      ["Deliver", 1],
    ])
    expect(result.steps.at(-1)?.state.transcript).toEqual({ a: [], b: [1] })
  })

  it("passes the fixed spec", async () => {
    // Arrange
    const options = { spec, config: fixedConfig }

    // Act
    const result = await check(options)

    // Assert
    expect(result.status).toBe("ok")
    expect(result.steps).toEqual([])
  })
})

describe("createGates", () => {
  it("runs held work in the order the test releases it", async () => {
    // Arrange
    const gates = createGates()
    const order: string[] = []
    const first = gates.hold("first", () => order.push("first"))
    const second = gates.hold("second", () => order.push("second"))

    // Act
    await gates.release("second")
    await gates.release("first")
    await Promise.all([first, second])

    // Assert
    expect(order).toEqual(["second", "first"])
    expect(gates.pending()).toEqual([])
  })

  it("names what is held when a release misses", async () => {
    // Arrange
    const gates = createGates()
    void gates.hold("reply:1", () => "text")

    // Act
    const release = gates.release("reply:2")

    // Assert
    await expect(release).rejects.toThrow('Nothing is held at "reply:2". Held: reply:1.')
  })
})

describe("replay", () => {
  it("reproduces the bug in code that has it", async () => {
    // Arrange
    const counterexample = await check({ spec })

    // Act
    const report = await replay(counterexample, buggyChat("active-request"))

    // Assert
    expect(report.status).toBe("reproduced")
    expect(report.steps).toHaveLength(4)
  })

  it("diverges at the delivery in code that guards by owner", async () => {
    // Arrange
    const counterexample = await check({ spec })

    // Act
    const report = await replay(counterexample, buggyChat("owner"))

    // Assert
    expect(report.status).toBe("diverged")
    expect(report.divergedAt).toBe(3)
    expect(report.steps.at(-1)?.differences).toEqual([
      { key: "transcript", expected: { a: [], b: [1] }, observed: { a: [], b: [] } },
    ])
    expect(renderStoryboard(report)).toContain("left the counterexample at step 3")
  })
})

describe("conform", () => {
  it("accepts a recorded run that the fixed spec allows", async () => {
    // Arrange
    const recorder = createRecorder()
    recorder.observe(null, { active: "a", transcript: { a: [], b: [] } })
    recorder.observe("Submit", { active: "a" }, [1])
    recorder.observe("Select", { active: "b" }, ["b"])
    recorder.observe("Deliver", { transcript: { a: [], b: [] } }, [1])

    // Act
    const result = await conform({ spec, config: fixedConfig, trace: recorder.lines() })

    // Assert
    expect(result.verdict).toBe("conforms")
  })

  it("rejects a recorded run where the stale reply landed", async () => {
    // Arrange
    const recorder = createRecorder()
    recorder.observe(null, { active: "a", transcript: { a: [], b: [] } })
    recorder.observe("Submit", { active: "a" }, [1])
    recorder.observe("Select", { active: "b" }, ["b"])
    recorder.observe("Deliver", { transcript: { a: [], b: [1] } }, [1])

    // Act
    const result = await conform({ spec, config: fixedConfig, trace: recorder.lines() })

    // Assert
    expect(result.verdict).toBe("diverges")
  })
})

describe("explore", () => {
  it("builds a tour that takes every transition of the fixed spec", async () => {
    // Arrange
    const graph = await stateGraph({ spec, config: fixedConfig })

    // Act
    const tour = transitionTour(graph)

    // Assert
    expect(graph.states.size).toBe(231)
    const taken = new Set(tour.flatMap((behaviour) => behaviour.steps.slice(1).map((step, i) => `${JSON.stringify(behaviour.steps[i]!.state)}>${step.action}${JSON.stringify(step.params)}`)))
    expect(taken.size).toBe(graph.edges.filter((edge) => edge.from !== edge.to).length)
  })

  it("agrees with code that follows the fixed spec", async () => {
    // Arrange
    const graph = await stateGraph({ spec, config: fixedConfig })

    // Act
    const report = await explore(graph, buggyChat("owner"))

    // Assert
    expect(report.failures).toEqual([])
  })

  it("finds both bugs in the shipped guard, including one NoCrossTalk cannot see", async () => {
    // Arrange
    const graph = await stateGraph({ spec, config: fixedConfig })

    // Act
    const report = await explore(graph, buggyChat("active-request"))
    const paths = report.failures.map((failure) => failure.steps.map((step) => step.label).join(" "))

    // Assert: the cross-talk the model check reports...
    expect(paths).toContain('Init Submit(1) Select("b") Deliver(1)')
    // ...and a lost reply it doesn't: an earlier request's reply is dropped as stale.
    expect(paths).toContain("Init Submit(2) Submit(1) Deliver(2)")
  })
})
