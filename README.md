# Heddle

**A small programming language for designing woven cloth.**

You write how the loom is threaded and how it is worked. Heddle draws the cloth,
tells you whether it will hold together, and writes the instructions to weave it.

<table>
<tr>
<td>

```heddle
draft "Rosepath"

let rose = 1..4 1 4..2

threading: rose
tieup:     twill(2/2)
treadling: rose

warp: cream
weft: madder
```

</td>
<td><img src="docs/images/rosepath.svg" width="300" alt="Rosepath: rows of small red diamonds on cream"></td>
<td><img src="docs/images/rosepath-draft.svg" width="300" alt="The same cloth as a weaver's draft, with the threading on top and the treadling at the side"></td>
</tr>
</table>

Looms were programmed with punched cards more than a century before computers were, and a
weaver's draft is still a program. It has repeats, named parts and parameters. It
has bugs too: a thread that is never caught, or a cloth that looks perfect on the
loom and comes off it as two separate cloths.

## Try it in a minute

**In a browser.** Download [`playground/heddle.html`](playground/heddle.html) and
open it. It is one file, needs no internet, and sends nothing anywhere.

<img src="docs/images/playground.png" width="800" alt="The playground, with the pattern on the left and the cloth on the right. Heddle warns that this cloth is really two, and colours one red and the other blue.">

**In a terminal.** With [Node.js](https://nodejs.org) 22.18 or later there is
nothing to install:

```
git clone https://github.com/munna7862/heddle
cd heddle
node src/cli.ts check gallery/falls-apart.heddle
node src/cli.ts show gallery/houndstooth.heddle --view cloth
node src/cli.ts draw gallery/tartan.heddle --view cloth -o tartan.svg
```

## What it catches

This draft looks ordinary. Every thread goes over some and under others, and no
thread skips more than three. Heddle finds that it is really two cloths, one lying
on the other:

```
$ node src/cli.ts check gallery/falls-apart.heddle
A cloth that falls apart

  Loom           4 shafts, 4 treadles
  Repeat         4 ends by 4 picks
  Cloth          does not hold together
  Longest float  end 1 across 3 picks from pick 1, on the face
  Face           50% warp
  Plain weave    shafts 1+3 against 2+4

problem: the cloth comes off the loom as 2 separate layers (top: ends 1 and 2 with picks 2 and 4; bottom: ends 3 and 4 with picks 1 and 3)
  = help: if you mean to weave 2 cloths at once, say so with `layers 2`; otherwise let a thread of one cross into the other
```

Mistakes in the text point at the exact place, even inside a function:

```
error: there is no shaft 5: this loom has 4
 --> twill.heddle:3:19
  |
3 | let unit(k) = 1 k 5 k
  |                   ^
```

## What it can do

| Command | What you get |
| --- | --- |
| `check` | Mistakes, long floats, loose threads, and whether the cloth holds together |
| `show` | The draft in your terminal, or the cloth in colour with `--view cloth` |
| `draw` | An SVG picture of the draft, the cloth, or the back of the cloth |
| `steps` | Instructions for warping, threading, tying up and weaving |
| `wif` | A WIF file, which other weaving software can open |
| `import` | Heddle source from a WIF file |
| `solve` | A drawn pattern of `#` and `.` turned into a draft on the fewest shafts, with each end on one |
| `treadles` | A draft rewritten to press up to two treadles at a time, if that saves any |

Run `node src/cli.ts --help` for the options. Everything is in the library too:
see [`src/index.ts`](src/index.ts).

## The language in one example

```heddle
draft "Two blocks of summer and winter"

colour berry = #7a2440                       // your own colours, or built-in yarn names

let unit(block) = 1 block 2 block            // a function: fill in the blank

threading: each(unit, 3 3 4 4 3 4)           // 1 3 2 3 1 3 2 3 1 4 2 4 …
tieup:     1+2 3+4  1+3 2+3  1+4 2+4         // + ties shafts together
treadling: interleave(1 2, 3 4 4 3) * 3      // plain weave between pattern picks
           interleave(1 2, 5 6 6 5) * 3

warp: linen
weft: linen berry                            // colours repeat to fill the cloth
maxfloat 3                                   // complain about anything longer
```

The [language reference](docs/language.md) covers all of it in one page, and the
[gallery](docs/gallery.md) has 18 cloths to start from, including houndstooth, denim,
damask, overshot and double weave.

## How it is built

[The design](docs/design.md) explains the parts and the algorithms, and
[the decisions](docs/decisions.md) record why things are the way they are. In short:

- A lexer, a parser and a compiler turn text into a draft. The language has no
  loops and no recursion, so every program ends.
- "Does it hold together?" is a question about graphs: draw an arrow from each
  thread to every thread it passes over, and the separate layers are the strongly
  connected components.
- There are no runtime dependencies.

To work on it:

```
npm ci --ignore-scripts
npm test                 # everything but the browser
npm run typecheck
npm run build            # rebuilds playground/heddle.html
npm run test:browser     # needs Google Chrome
```

## What it does not do

It does not work out yarn amounts or sett, drive a computer-controlled loom, or
handle anything but one warp crossing one weft. It reads 48 sample WIF files
correctly, credited to four other weaving programs, but none of those programs has
opened a file from Heddle yet. [WIF files](docs/wif.md) says exactly what was checked. If one gives you
trouble, please open an issue.

## Licence

[MIT](LICENSE)
