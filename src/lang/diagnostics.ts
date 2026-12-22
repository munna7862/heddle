/** A stretch of source text, as offsets from the start of the file. `end` is not included. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

export interface Diagnostic {
  readonly severity: "error" | "warning";
  readonly message: string;
  /** Where the trouble is. Left out when it is something missing from the file. */
  readonly span?: Span;
  /** What to do about it. */
  readonly help?: string;
}

/** A place in the source as a person counts it: both start at 1. */
export interface Position {
  readonly line: number;
  readonly column: number;
}

const LINE_BREAK = /\r\n|\r|\n/;

const LONGEST_LINE = 160;

/** Finds the line and column of an offset. */
export function positionAt(source: string, offset: number): Position {
  const before = source.slice(0, offset).split(LINE_BREAK);
  return { line: before.length, column: before.at(-1)!.length + 1 };
}

/** Thrown inside the parser and compiler to give up on one statement and go on to the next. */
export class SourceError extends Error {
  override name = "SourceError";
  readonly diagnostic: Diagnostic;
  constructor(message: string, span: Span, help?: string) {
    super(message);
    this.diagnostic = { severity: "error", message, span, ...(help === undefined ? {} : { help }) };
  }
}

/** Writes a diagnostic with the source line it is about and a marker under the exact place. */
export function formatDiagnostic(diagnostic: Diagnostic, source: string, fileName: string): string {
  const { severity, message, span, help } = diagnostic;
  const lines = [`${severity}: ${message}`];
  let indent = " ";
  if (span) {
    const { line, column } = positionAt(source, span.start);
    const whole = source.split(LINE_BREAK)[line - 1]!;
    // A very long line is shown only around the place that matters.
    const from = column > LONGEST_LINE ? column - LONGEST_LINE / 2 : 0;
    const text = whole.slice(from, from + LONGEST_LINE);
    const number = String(line);
    indent = " ".repeat(number.length);
    // A span can run over several lines, but only its first line is shown.
    const width = Math.max(1, Math.min(span.end - span.start, from + text.length - column + 1));
    // Keep tabs in the padding so that the marker lines up however wide they are drawn.
    const padding = text.slice(0, column - 1 - from).replace(/[^\t]/g, " ");
    lines.push(`${indent}--> ${fileName}:${line}:${column}`);
    lines.push(`${indent} |`);
    lines.push(`${number} | ${text}`);
    lines.push(`${indent} | ${padding}${"^".repeat(width)}`);
  } else {
    lines.push(`${indent}--> ${fileName}`);
  }
  if (help !== undefined) lines.push(`${indent} = help: ${help}`);
  return lines.join("\n");
}
