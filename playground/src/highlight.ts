import { escapeHtml } from "../../src/io/svg.ts";
import { YARN_COLOURS } from "../../src/lang/colours.ts";
import type { Diagnostic } from "../../src/lang/diagnostics.ts";
import { tokenize, type Token } from "../../src/lang/lexer.ts";

interface Piece {
  readonly start: number;
  readonly end: number;
  readonly className: string;
  readonly colour?: string;
}

/**
 * Colours source text as HTML. The text itself is not changed in any way, since
 * the result has to line up letter for letter with the box being typed in.
 */
export function highlight(source: string, diagnostics: readonly Diagnostic[]): string {
  const { tokens } = tokenize(source);
  const defined = definedColours(tokens);
  const pieces = tokens.flatMap((token): Piece[] => {
    const { start, end } = token.span;
    switch (token.kind) {
      case "statement":
        return [{ start, end, className: "t-word" }];
      case "string":
        return [{ start, end, className: "t-text" }];
      case "symbol":
        return [{ start, end, className: "t-mark" }];
      case "colour":
        return [{ start, end, className: "t-colour", colour: token.colour }];
      case "name": {
        const colour = defined.get(token.name) ?? YARN_COLOURS.get(token.name);
        return colour ? [{ start, end, className: "t-colour", colour }] : [];
      }
      default:
        return [];
    }
  });
  pieces.push(...comments(source, tokens));
  pieces.sort((a, b) => a.start - b.start);

  // Mistakes can cover part of a token or several, so cut the text wherever anything starts or ends.
  const faults = diagnostics.flatMap(({ span, severity }) =>
    span ? [{ start: span.start, end: Math.max(span.end, span.start + 1), className: `t-${severity}` }] : [],
  );
  const cuts = new Set([0, source.length]);
  for (const { start, end } of [...pieces, ...faults]) cuts.add(start).add(Math.min(end, source.length));
  const places = [...cuts].sort((a, b) => a - b);

  let html = "";
  let next = 0;
  let within: (typeof faults)[number] | undefined;
  for (let i = 0; i + 1 < places.length; i++) {
    const [start, end] = [places[i]!, places[i + 1]!];
    while (next < pieces.length && pieces[next]!.end <= start) next++;
    const piece = pieces[next] && pieces[next]!.start <= start ? pieces[next] : undefined;
    const fault = faults.find((f) => f.start <= start && end <= f.end);
    if (fault !== within) {
      html += `${within ? "</span>" : ""}${fault ? `<span class="${fault.className}">` : ""}`;
      within = fault;
    }
    let text = escapeHtml(source.slice(start, end));
    if (piece) {
      const style = piece.colour ? ` style="--yarn:${piece.colour}"` : "";
      text = `<span class="${piece.className}"${style}>${text}</span>`;
    }
    html += text;
  }
  if (within) html += "</span>";
  // A line break at the very end takes up no room in HTML, but it does in a text box.
  return `${html}\n`;
}

function definedColours(tokens: readonly Token[]): Map<string, string> {
  const colours = new Map<string, string>();
  tokens.forEach((token, i) => {
    const [name, , colour] = tokens.slice(i + 1, i + 4);
    const defines = token.kind === "statement" && (token.word === "colour" || token.word === "color");
    if (defines && name?.kind === "name" && colour?.kind === "colour") colours.set(name.name, colour.colour);
  });
  return colours;
}

/** Comments are not tokens, so they are looked for in the gaps between them. */
function comments(source: string, tokens: readonly Token[]): Piece[] {
  const found: Piece[] = [];
  let at = 0;
  for (const { span } of tokens) {
    for (const match of source.slice(at, span.start).matchAll(/\/\/[^\r\n]*/g)) {
      const start = at + match.index;
      found.push({ start, end: start + match[0].length, className: "t-comment" });
    }
    at = span.end;
  }
  return found;
}
