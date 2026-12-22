# Design

## What Heddle is for

A weaver plans cloth with a *draft*: which shaft each warp thread goes through
(the threading), which shafts each treadle moves (the tie-up), and which
treadles to press for each weft thread (the treadling). Together these decide
where every thread goes over or under every other one. That grid of overs and
unders is the *drawdown*, and it is what the cloth will look like.

A draft is a program for a loom. It has repeats, named parts and parameters,
and it has bugs: a thread that never gets caught, or a cloth that looks perfect
on the loom and comes off it as two separate cloths. Heddle treats it like a
program. You write the draft as text, and the compiler draws the cloth, checks
that it will hold together, and writes the files and instructions to weave it.

## What it does

| Direction | Input | Output |
| --- | --- | --- |
| Forward | Heddle source | Drawdown, checks, SVG, WIF, loom instructions |
| Backward | A drawn grid | The draft that weaves it on the fewest shafts |
| Across | A WIF file from other software | Heddle source |

## What it leaves out

- Yarn, sett and shrinkage. These need knowledge about the yarn that a draft
  does not hold, and a wrong estimate costs the weaver money.
- Anything beyond one warp set crossing one weft set at right angles, so no
  triaxial weaves, tapestry, lace twists or pile.
- A loom driver for computer-controlled looms. WIF covers the hand-off.

## Shape of the code

```
source text ──lexer──▶ tokens ──parser──▶ syntax tree ──compiler──▶ Draft
                                                                    │
                       WIF file ──reader──────────────────────────▶ │
                       drawn grid ──solver────────────────────────▶ │
                                                                    ▼
             drawdown ◀── weave ──┬── checks (layers, floats, structure)
                                  ├── SVG, terminal picture
                                  ├── WIF
                                  ├── loom instructions
                                  └── Heddle source
```

`Draft` is the narrow waist. Every reader produces one and every writer
consumes one, so each reader works with each writer without knowing it exists.

- `src/core` knows about cloth and nothing about text.
- `src/lang` turns text into a `Draft` and a `Draft` back into text.
- `src/io` holds the file formats and the pictures.
- `src/cli.ts` and `playground/` are two thin shells over the same library.

The library has no runtime dependencies and touches neither the file system nor
the network. Only the shells do.

## The checks

### Does the cloth hold together?

Take every thread as a node, and draw an arrow from thread *a* to thread *b*
when *a* passes over *b*. If some group of threads could be lifted off the rest,
then no arrow points into that group from outside. So the cloth holds together
exactly when the graph is *strongly connected*: every thread can reach every
other by following arrows. When it is not, its strongly connected components
are the separate layers, and the arrows between them say which lies on top.

Heddle finds the components with Tarjan's algorithm. This gives the same verdict
as the row-and-column-sum test that C. R. J. Clapham published in 1980, and it
also says *which* threads come away, which is what a weaver needs to fix it.
Clapham's test is in the test suite as an independent second opinion.

A draft is normally a repeat that tiles the cloth. Checking one repeat is
enough: threads in the same position of two repeats go over and under exactly
the same things, so any path that joins two threads in one repeat joins all of
their copies too.

### Floats

A float is a stretch where a thread passes over, or under, several others
without interlacing. Long floats snag. They are measured around the edge of the
repeat, since the last end of one repeat sits next to the first end of the next.

### Fewest shafts

Two ends that behave differently on any pick cannot share a shaft, and two that
always behave the same can. So with each end on one shaft, which is how nearly all
looms are threaded, the fewest shafts for a drawdown is the number of different
columns, and no search is needed. The same argument gives the fewest
treadles when the weaver presses one at a time.

Pressing two treadles together can need fewer. Finding the fewest is a hard
combinatorial problem, so Heddle searches with a limit and says whether the
answer is proven or only the best it found. The search uses a result credited to
Tekla Lewin, that it is enough to consider treadles which are intersections of
the lifts you need, as used by Tim McLarnan's treadle reducer.

## How it is tested

Code that checks its own output proves little, so the important results are
tested against something that did not come from this code:

- published counts: of the 65,536 possible 4×4 grids, 22,730 hold together, and
  a set of 3-shaft designs counted by Rasmussen;
- published worked examples, such as Clapham's row-and-column test and the
  satin counters for 2 to 24 shafts;
- a second implementation of the same question written a different way;
- laws that must hold for random drafts, such as reading back a written file
  gives the same draft.

## Sources

- C. R. J. Clapham, "When a fabric hangs together", *Bulletin of the London
  Mathematical Society* 12 (1980), 161–164. Heddle's authors read it through
  Rasmussen's restatement, not in the original.
- S. L. Rasmussen, "On 3-harness weaving: cataloging designs generated by
  fundamental blocks having distinct rows and columns", *Electronic Journal of
  Combinatorics* 15 (2008), R1.
- B. Grünbaum and G. C. Shephard, "Satins and twills: an introduction to the
  geometry of fabrics", *Mathematics Magazine* 53 (1980), 139–161.
- R. E. Griswold's weaving articles, University of Arizona.
- T. McLarnan, *Treadle Reducer*, Earlham College.
- *Weaving Information File Specification*, version 1.1 (1997).
- The 4×4 census figure: "When a weaving draft falls apart", artwaste.land.
