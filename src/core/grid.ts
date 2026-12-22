import { MAX_CROSSINGS } from "./limits.ts";

/**
 * A drawdown: which thread is on top at each crossing.
 *
 * Rows are picks and columns are ends. `true` means the warp end is on top,
 * which is drawn as a filled square.
 */
export class Grid {
  readonly picks: number;
  readonly ends: number;
  readonly #cells: Uint8Array;

  constructor(picks: number, ends: number, warpUp: (pick: number, end: number) => boolean) {
    this.picks = picks;
    this.ends = ends;
    this.#cells = new Uint8Array(picks * ends);
    for (let p = 0; p < picks; p++) {
      for (let e = 0; e < ends; e++) this.#cells[p * ends + e] = warpUp(p, e) ? 1 : 0;
    }
  }

  /** Builds a grid from rows of text. `#`, `X` and `1` are warp up; `.`, `-` and `0` are weft up. */
  static parse(text: string): Grid {
    const rows = text
      .split(/\r?\n/)
      .map((line, index) => ({ cells: line.replace(/\s+/g, ""), line: index + 1 }))
      .filter((row) => row.cells !== "");
    const width = rows[0]?.cells.length ?? 0;
    if (width === 0) throw new GridError("the grid is empty");
    if (width * rows.length > MAX_CROSSINGS) {
      throw new GridError(`the grid is ${rows.length} by ${width}, and the most is ${MAX_CROSSINGS.toLocaleString("en-US")} squares`);
    }
    for (const { cells, line } of rows) {
      const bad = /[^#xX1.\-0]/.exec(cells);
      if (bad) {
        throw new GridError(`line ${line} has "${bad[0]}"; use # where the warp is on top and . where the weft is`);
      }
      if (cells.length !== width) {
        throw new GridError(`line ${line} has ${cells.length} squares, but the first row has ${width}`);
      }
    }
    return new Grid(rows.length, width, (p, e) => /[#xX1]/.test(rows[p]!.cells[e]!));
  }

  warpUp(pick: number, end: number): boolean {
    return this.#cells[pick * this.ends + end] === 1;
  }

  /** The grid as text: `#` for warp up and `.` for weft up. */
  toString(): string {
    const rows: string[] = [];
    for (let p = 0; p < this.picks; p++) rows.push(this.rowKey(p));
    return rows.join("\n");
  }

  /** One pick as text. Two picks weave alike exactly when their keys are equal. */
  rowKey(pick: number): string {
    let key = "";
    for (let e = 0; e < this.ends; e++) key += this.warpUp(pick, e) ? "#" : ".";
    return key;
  }

  /** One end as text. Two ends weave alike exactly when their keys are equal. */
  columnKey(end: number): string {
    let key = "";
    for (let p = 0; p < this.picks; p++) key += this.warpUp(p, end) ? "#" : ".";
    return key;
  }

  equals(other: Grid): boolean {
    return (
      this.picks === other.picks &&
      this.ends === other.ends &&
      this.#cells.every((cell, i) => cell === other.#cells[i])
    );
  }
}

export class GridError extends Error {
  override name = "GridError";
}
