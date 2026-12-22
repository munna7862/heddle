import { escapeHtml } from "../../src/io/svg.ts";

/**
 * Turns the instructions into HTML. This knows only the Markdown that
 * `writeSteps` writes: headings, tables, lists, paragraphs, bold and code.
 */
export function renderMarkdown(markdown: string): string {
  return markdown
    .trim()
    .split(/\n{2,}/)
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
  return `<table><thead>${row(heading!, "th")}</thead><tbody>${body.map((line) => row(line, "td")).join("")}</tbody></table>`;
}

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, "<code>$1</code>");
}
