import { Grid } from "../../src/index.ts";

export const SMALLEST = 2;
export const LARGEST = 40;

/** A cloth being painted by hand. Changing it gives a new one. */
export class Painting {
  readonly grid: Grid;

  constructor(grid: Grid) {
    this.grid = grid;
  }

  static blank(picks: number, ends: number): Painting {
    return new Painting(new Grid(picks, ends, () => false));
  }

  /** The same pattern on more or fewer threads, repeating to fill any new ones. */
  resized(picks: number, ends: number): Painting {
    const { grid } = this;
    return new Painting(new Grid(picks, ends, (p, e) => grid.warpUp(p % grid.picks, e % grid.ends)));
  }

  with(pick: number, end: number, isUp: boolean): Painting {
    const { grid } = this;
    return new Painting(new Grid(grid.picks, grid.ends, (p, e) => (p === pick && e === end ? isUp : grid.warpUp(p, e))));
  }

  inverted(): Painting {
    const { grid } = this;
    return new Painting(new Grid(grid.picks, grid.ends, (p, e) => !grid.warpUp(p, e)));
  }

  /** Draws the squares, with a frame around the one the keyboard is on. As in a picture of cloth, end 1 is on the right and pick 1 at the bottom. */
  draw(cursor: { pick: number; end: number } | undefined): string {
    const { ends, picks } = this.grid;
    const x = (end: number): number => ends - 1 - end;
    const y = (pick: number): number => picks - 1 - pick;
    let filled = "";
    let lines = "";
    for (let p = 0; p < picks; p++) for (let e = 0; e < ends; e++) if (this.grid.warpUp(p, e)) filled += `M${x(e)} ${y(p)}h1v1h-1z`;
    for (let e = 0; e <= ends; e++) lines += `M${e} 0v${picks}`;
    for (let p = 0; p <= picks; p++) lines += `M0 ${p}h${ends}`;
    const frame = cursor
      ? `<rect x="${x(cursor.end) + 0.08}" y="${y(cursor.pick) + 0.08}" width="0.84" height="0.84" fill="none" stroke="#d6453d" stroke-width="0.16"/>`
      : "";
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.1 -0.1 ${ends + 0.2} ${picks + 0.2}" aria-hidden="true">` +
      `<rect width="${ends}" height="${picks}" fill="#ffffff"/><path fill="#20242c" d="${filled}"/>` +
      `<path fill="none" stroke="#aeb5c0" stroke-width="0.05" d="${lines}"/>${frame}</svg>`
    );
  }
}
