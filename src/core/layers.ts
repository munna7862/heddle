import type { Grid } from "./grid.ts";

/** Threads that are held together by one another. Numbers count from 1. */
export interface Layer {
  readonly ends: readonly number[];
  readonly picks: readonly number[];
}

/**
 * Splits a cloth into its separate layers, from the top one down.
 *
 * Draw an arrow from each thread to every thread it passes over. Threads that
 * can reach each other along the arrows are locked together, so the layers are
 * the strongly connected components of that graph. One layer means the cloth
 * holds together. The graph has an arrow one way or the other between every end
 * and every pick, so it is never stored: the grid is the graph.
 *
 * Tarjan's algorithm, written with an explicit stack because a wide cloth would
 * overflow the call stack.
 */
export function findLayers(grid: Grid): Layer[] {
  const { ends, picks } = grid;
  const total = ends + picks;
  // Threads 0..ends-1 are ends, and the rest are picks.
  const passesOver = (a: number, b: number): boolean =>
    a < ends ? grid.warpUp(b - ends, a) : !grid.warpUp(a - ends, b);
  const firstCrossed = (a: number): number => (a < ends ? ends : 0);
  const lastCrossed = (a: number): number => (a < ends ? total : ends);

  const UNSEEN = -1;
  const order = new Int32Array(total).fill(UNSEEN);
  const reach = new Int32Array(total);
  const onStack = new Uint8Array(total);
  const stack: number[] = [];
  const components: number[][] = [];
  let clock = 0;

  const enter = (thread: number): { thread: number; next: number } => {
    order[thread] = reach[thread] = clock++;
    stack.push(thread);
    onStack[thread] = 1;
    return { thread, next: firstCrossed(thread) };
  };

  for (let root = 0; root < total; root++) {
    if (order[root] !== UNSEEN) continue;
    const calls = [enter(root)];
    while (calls.length > 0) {
      const call = calls.at(-1)!;
      const { thread } = call;
      if (call.next < lastCrossed(thread)) {
        const other = call.next++;
        if (!passesOver(thread, other)) continue;
        if (order[other] === UNSEEN) calls.push(enter(other));
        else if (onStack[other]) reach[thread] = Math.min(reach[thread]!, order[other]!);
        continue;
      }
      calls.pop();
      const parent = calls.at(-1)?.thread;
      if (parent !== undefined) reach[parent] = Math.min(reach[parent]!, reach[thread]!);
      if (reach[thread] === order[thread]) {
        const component = stack.splice(stack.lastIndexOf(thread));
        for (const member of component) onStack[member] = 0;
        components.push(component);
      }
    }
  }

  // Tarjan's algorithm finishes a component only after everything it passes over,
  // so the components come out from the bottom of the cloth to the top.
  return components.reverse().map((component) => {
    const sorted = component.sort((a, b) => a - b);
    return {
      ends: sorted.filter((t) => t < ends).map((t) => t + 1),
      picks: sorted.filter((t) => t >= ends).map((t) => t - ends + 1),
    };
  });
}
