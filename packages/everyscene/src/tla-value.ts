/**
 * Parses the TLA+ values that TLC and everystate print into plain JSON.
 *
 * | TLA+                    | JSON                                   |
 * | ----------------------- | -------------------------------------- |
 * | `1`, `-2`               | `1`, `-2`                              |
 * | `TRUE`, `FALSE`         | `true`, `false`                        |
 * | `"a"`, model value `a`  | `"a"`                                  |
 * | `<<1, 2>>`              | `[1, 2]`                               |
 * | `{1, 2}`                | `[1, 2]` (printed order, which is sorted) |
 * | `[a |-> 1]`             | `{ "a": 1 }`                           |
 * | `(1 :> "x" @@ 2 :> "y")`| `{ "1": "x", "2": "y" }`               |
 *
 * A function over `1..n` prints as a tuple, so it parses to an array:
 * `owner[1]` in the spec is `owner[0]` here.
 */
export type TlaValue =
  | number
  | boolean
  | string
  | ReadonlyArray<TlaValue>
  | { readonly [key: string]: TlaValue }

export class TlaParseError extends Error {
  constructor(message: string, readonly source: string, readonly offset: number) {
    super(`${message} at offset ${offset} in ${JSON.stringify(source)}`)
    this.name = "TlaParseError"
  }
}

export function parseTlaValue(source: string): TlaValue {
  const parser = new Parser(source)
  const value = parser.value()
  parser.skipSpace()
  if (!parser.done()) parser.fail("Unexpected trailing input")
  return value
}

class Parser {
  private offset = 0
  constructor(private readonly source: string) {}

  done(): boolean {
    return this.offset >= this.source.length
  }

  fail(message: string): never {
    throw new TlaParseError(message, this.source, this.offset)
  }

  skipSpace(): void {
    while (!this.done() && /\s/.test(this.source[this.offset]!)) this.offset++
  }

  private startsWith(token: string): boolean {
    return this.source.startsWith(token, this.offset)
  }

  private eat(token: string): boolean {
    this.skipSpace()
    if (!this.startsWith(token)) return false
    this.offset += token.length
    return true
  }

  private expect(token: string): void {
    if (!this.eat(token)) this.fail(`Expected ${JSON.stringify(token)}`)
  }

  value(): TlaValue {
    this.skipSpace()
    if (this.startsWith("<<")) return this.sequence("<<", ">>")
    if (this.startsWith("{")) return this.sequence("{", "}")
    if (this.startsWith("[")) return this.record()
    if (this.startsWith("(")) return this.functionValue()
    if (this.startsWith('"')) return this.string()
    const match = /^-?\d+/.exec(this.source.slice(this.offset))
    if (match) {
      this.offset += match[0].length
      return Number(match[0])
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.source.slice(this.offset))
    if (word) {
      this.offset += word[0].length
      if (word[0] === "TRUE") return true
      if (word[0] === "FALSE") return false
      return word[0]
    }
    return this.fail("Expected a value")
  }

  private sequence(open: string, close: string): TlaValue[] {
    this.expect(open)
    const items: TlaValue[] = []
    if (this.eat(close)) return items
    do items.push(this.value())
    while (this.eat(","))
    this.expect(close)
    return items
  }

  private record(): { [key: string]: TlaValue } {
    this.expect("[")
    const record: { [key: string]: TlaValue } = {}
    if (this.eat("]")) return record
    do {
      this.skipSpace()
      const key = /^[A-Za-z0-9_]+/.exec(this.source.slice(this.offset))
      if (!key) this.fail("Expected a record field")
      this.offset += key[0].length
      this.expect("|->")
      record[key[0]] = this.value()
    } while (this.eat(","))
    this.expect("]")
    return record
  }

  private functionValue(): { [key: string]: TlaValue } {
    this.expect("(")
    const fn: { [key: string]: TlaValue } = {}
    do {
      const key = this.value()
      this.expect(":>")
      fn[typeof key === "string" ? key : JSON.stringify(key)] = this.value()
    } while (this.eat("@@"))
    this.expect(")")
    return fn
  }

  private string(): string {
    this.expect('"')
    let out = ""
    while (!this.done() && this.source[this.offset] !== '"') {
      const char = this.source[this.offset++]!
      if (char === "\\") {
        const next = this.source[this.offset++]
        out += next === "n" ? "\n" : next === "t" ? "\t" : (next ?? "")
      } else out += char
    }
    this.expect('"')
    return out
  }
}
