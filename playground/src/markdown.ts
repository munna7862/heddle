import { escapeHtml } from "../../src/io/svg.ts";
import { highlight } from "./highlight.ts";

/** Turns the language reference into HTML. It has blocks of code, which the instructions never do. */
export function renderReference(markdown: string): string {
  // Every second part is what stands between two fences, with the name of its language in front.
  return markdown
    .split(/^```/m)
    .map((part, i) => (i % 2 === 1 ? codeBlock(part) : renderMarkdown(part)))
    .filter((html) => html !== "")
    .join("\n");
}

function codeBlock(fenced: string): string {
  const [language, code] = [fenced.slice(0, fenced.indexOf("\n")), fenced.slice(fenced.indexOf("\n") + 1)];
  return `<pre>${language === "heddle" ? highlight(code.trimEnd(), []) : escapeHtml(code)}</pre>`;
}

/**
 * Turns the instructions into HTML. This knows only the Markdown that
 * `writeSteps` writes: headings, tables, lists, paragraphs, bold and code.
 */
export function renderMarkdown(markdown: string): string {
  return markdown
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block !== "")
    .map((block) => {
      const lines = block.split("\n");
      const first = lines[0]!;
      const heading = /^(#{1,2}) (.*)$/.exec(first);
      if (heading) return `<h${heading[1]!.length}>${inline(heading[2]!)}</h${heading[1]!.length}>`;
      if (first.startsWith("| ")) return table(lines);
      if (first.startsWith("- ")) return `<ul>${lines.map((line) => `<li>${inline(line.slice(2))}</li>`).join("")}</ul>`;
      return `<p>${inline(lines.join(" "))}</p>`;
    })
    .join("\n");
}

function table(lines: readonly string[]): string {
  const cells = (line: string): string[] => line.replace(/^\||\|$/g, "").split("|").map((cell) => inline(cell.trim()));
  const row = (line: string, tag: string): string => `<tr>${cells(line).map((cell) => `<${tag}>${cell}</${tag}>`).join("")}</tr>`;
  const [heading, , ...body] = lines;
  return `<div class="wide"><table><thead>${row(heading!, "th")}</thead><tbody>${body.map((line) => row(line, "td")).join("")}</tbody></table></div>`;
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>");
}
