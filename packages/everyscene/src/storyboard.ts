import type { ReplayReport } from "./replay.ts"

export interface StoryboardOptions {
  /** CSS for the captured HTML, so each frame looks like the app. */
  readonly css?: string
  readonly title?: string
}

/**
 * Renders a replay as one self-contained HTML page: every step of the counterexample, what the
 * spec expected, what the app showed, and the captured UI. Open it in a browser or attach it to a PR.
 */
export function renderStoryboard(report: ReplayReport, options: StoryboardOptions = {}): string {
  const title = options.title ?? `${report.invariant ?? "Counterexample"} · ${report.adapter}`
  const last = report.steps.length - 1
  const frames = report.steps.map((step, position) => {
    const failed = step.differences.length > 0 || step.error !== undefined
    const forbidden = report.status === "reproduced" && position === last
    const mark = failed ? "app differs" : forbidden ? `violates ${report.invariant ?? "the spec"}` : "matches"
    const frame = step.capture?.html
      ? `<iframe title="${escapeHtml(`UI after ${step.label}`)}" srcdoc="${escapeHtml(
          `<!doctype html><meta charset="utf-8"><style>html { zoom: .62 } ${options.css ?? ""}</style>${step.capture.html}`,
        )}"></iframe>`
      : step.capture?.image
        ? `<img alt="${escapeHtml(`UI after ${step.label}`)}" src="${escapeHtml(step.capture.image)}">`
        : step.capture?.text
          ? `<pre class="capture">${escapeHtml(step.capture.text)}</pre>`
          : ""
    const differences = step.differences
      .map(
        (d) =>
          `<li><code>${escapeHtml(d.key)}</code>: spec <code>${escapeHtml(JSON.stringify(d.expected))}</code>, app <code>${escapeHtml(JSON.stringify(d.observed))}</code></li>`,
      )
      .join("")
    return `<article class="${failed ? "failed" : forbidden ? "forbidden" : "ok"}">
  <header><span class="index">${step.index}</span><h2>${escapeHtml(step.label)}</h2><span class="mark">${escapeHtml(mark)}</span></header>
  ${frame}
  <details${failed ? " open" : ""}><summary>Scene</summary>
    <dl><dt>Spec</dt><dd><pre>${escapeHtml(JSON.stringify(step.expected, null, 2))}</pre></dd>
    <dt>App</dt><dd><pre>${escapeHtml(JSON.stringify(step.observed, null, 2))}</pre></dd></dl>
    ${differences ? `<ul class="differences">${differences}</ul>` : ""}
    ${step.error ? `<p class="error">Action threw: ${escapeHtml(step.error)}</p>` : ""}
  </details>
</article>`
  })
  const verdict =
    report.status === "reproduced"
      ? `The app followed all ${report.steps.length} steps and ended in the state <code>${escapeHtml(report.invariant ?? "the spec")}</code> forbids.`
      : `The app left the counterexample at step ${report.divergedAt}.`
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
  body { margin: 0; padding: 2rem; background: Canvas; color: CanvasText; }
  h1 { font-size: 1.25rem; margin: 0 0 .25rem; }
  .verdict { margin: 0 0 1.5rem; opacity: .8; }
  .verdict.reproduced { color: #c2410c; opacity: 1; }
  main { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 1rem; }
  article { border: 1px solid color-mix(in srgb, CanvasText 15%, transparent); border-radius: 12px; padding: .75rem; }
  article.failed { border-color: #ea580c; }
  article.forbidden { border-color: #dc2626; box-shadow: 0 0 0 3px color-mix(in srgb, #dc2626 18%, transparent); }
  .forbidden .mark { color: #dc2626; opacity: 1; font-weight: 600; }
  header { display: flex; align-items: baseline; gap: .5rem; }
  h2 { font-size: .95rem; margin: 0; flex: 1; font-family: ui-monospace, monospace; }
  .index { font-variant-numeric: tabular-nums; opacity: .6; }
  .mark { font-size: .75rem; opacity: .7; }
  .failed .mark { color: #ea580c; opacity: 1; }
  iframe, img { width: 100%; height: 260px; border: 0; border-radius: 8px; background: white; margin-top: .5rem; }
  pre { font-size: .75rem; margin: 0; white-space: pre-wrap; }
  pre.capture { max-height: 260px; overflow: auto; margin-top: .5rem; padding: .5rem; border-radius: 8px; background: color-mix(in srgb, CanvasText 5%, transparent); }
  dl { display: grid; grid-template-columns: auto 1fr; gap: .25rem .75rem; }
  dt { font-weight: 600; font-size: .8rem; }
  summary { cursor: pointer; font-size: .8rem; margin-top: .5rem; }
  .differences { font-size: .8rem; padding-left: 1rem; }
</style>
<h1>${escapeHtml(title)}</h1>
<p class="verdict ${report.status}">${verdict}</p>
<main>
${frames.join("\n")}
</main>
</html>
`
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}
