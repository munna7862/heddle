# The Heddle language

A Heddle file describes one draft. This is a whole one:

```heddle
draft "Rosepath"

let rose = point(1..4)            // 1 2 3 4 3 2

threading: rose * 4
tieup:     twill(2/2)
treadling: rose * 4

warp: indigo
weft: cream
```

Line breaks and spaces only separate things. `//` starts a comment that runs to
the end of the line.

## Statements

| Statement | Meaning |
| --- | --- |
| `draft "Name"` | The name of the draft |
| `note "Text"` | A note, kept in the instructions and the WIF file. May be repeated |
| `shafts 8` | How many shafts the loom has. If left out, the highest one used |
| `treadles 10` | How many treadles the loom has. If left out, as many as the tie-up lists |
| `shed rising` | Tied shafts go up (the default). `shed sinking` means they go down |
| `colour rust = #a4472c` | Names a colour. `color` works too |
| `let name = …` | Names a sequence |
| `let name(a, b) = …` | Names a sequence with blanks to fill in |
| `threading: …` | The shaft for each end, starting at end 1 |
| `tieup: …` | The shafts tied to each treadle, starting at treadle 1 |
| `treadling: …` | The treadles pressed for each pick, starting at pick 1 |
| `liftplan: …` | The shafts moved for each pick, instead of `tieup` and `treadling` |
| `warp: …` | Colours of the ends. Repeats to fill the width |
| `weft: …` | Colours of the picks. Repeats to fill the length |
| `ends 240` | Width of the cloth. The threading repeats to fill it |
| `picks 300` | Length of the cloth. The treadling repeats to fill it |
| `maxfloat 5` | Report any float longer than this as a problem |
| `layers 2` | This many separate cloths are meant, one above the other. Any other number is a problem |

A draft needs `threading`, and either `tieup` with `treadling` or `liftplan`.
Everything else is optional. Each may appear once, except `note`, `colour` and
`let`.

If `ends` is left out, the cloth is as wide as it takes for the threading and the
warp colours to finish a repeat together. `picks` works the same way.

## Sequences

Everything after a `:` is a sequence, and so is everything after `let name =`.

| Write | Get |
| --- | --- |
| `1 2 3` | `1 2 3` |
| `1..4` | `1 2 3 4` |
| `4..1` | `4 3 2 1` |
| `1 2 * 3` | `1 2 2 2` |
| `(1 2) * 3` | `1 2 1 2 1 2` |
| `1+3 2+4` | two steps: 1 and 3 together, then 2 and 4 together |
| `1..3 + 5` | `1+5 2+5 3+5` |
| `(1 2) + (3 4)` | `1+3 2+4` |
| `0` | nothing: no treadle, or no shaft |

`+` joins step by step. Both sides must have the same number of steps, or one of
them must have just one. `..` binds tightest, then `+`, then `*`, and putting
things side by side comes last.

Colours make sequences too: `(indigo * 4 cream * 2) * 3`. A sequence holds either
numbers or colours, never both.

## Names

```heddle
let A = 1 2 1 2
let B = 3 4 3 4
threading: A B A A

let unit(k) = 1 k 2 k              // one block of summer and winter
threading: unit(3) * 2 unit(4)
```

A name must be defined before it is used, and that goes for names inside a
function too, so a function cannot use itself. There must be no space between a name
and its opening bracket: `unit(3)` fills in the blank, while `A (1 2)` is `A`
followed by `1 2`.

## Built-in functions

| Function | Meaning | Example |
| --- | --- | --- |
| `point(s)` | There and back, ready to repeat: neither turning point is doubled | `point(1..4)` is `1 2 3 4 3 2` |
| `mirror(s)` | There and all the way back, with one centre | `mirror(1..4)` is `1 2 3 4 3 2 1` |
| `reverse(s)` | Back to front | `reverse(1 2 4)` is `4 2 1` |
| `rotate(s, n)` | Start `n` steps later | `rotate(1..4, 1)` is `2 3 4 1` |
| `take(s, n)` | The first `n` steps | `take(1..8, 3)` is `1 2 3` |
| `shift(s, n, size)` | Every number moved up by `n`, wrapping after `size` | `shift(1..4, 2, 4)` is `3 4 1 2` |
| `advance(s, times, n, size)` | `s`, then `s` shifted by `n`, then by `2n`, and so on | `advance(1..3, 3, 1, 4)` is `1 2 3 2 3 4 3 4 1` |
| `interleave(a, b, …)` | One step from each in turn. Shorter ones start again until all finish together | `interleave(5 6, 1 1 2 2)` is `5 1 6 1 5 2 6 2` |
| `each(f, s)` | `f` filled in with each step of `s` in turn | `each(unit, 3 4)` is `unit(3) unit(4)` |
| `twill(a/b/…)` | The tie-up for a twill: over `a`, under `b`, and so on | `twill(2/2)` is `1+2 2+3 3+4 1+4` |
| `satin(n, move)` | The tie-up for a warp-faced satin on `n` shafts | `satin(5, 2)` |
| `sateen(n, move)` | The same, weft-faced: one shaft at a time | `sateen(5, 2)` is `1 3 5 2 4` |

A regular satin needs a move that shares no divisor with the number of shafts and
is not 1 or one less than it. None exists for 3, 4 or 6 shafts, and Heddle says
so.

These tie-ups are written for a rising shed. With `shed sinking` the tied shafts
go down instead, so `twill(3/1)` weaves a 1/3 twill and `satin` weaves a sateen.

## Colours

Write a colour as `#rgb` or `#rrggbb`, define it with `colour`, or use one of the
built-in yarn names: `white`, `cream`, `linen`, `silver`, `grey`, `charcoal`,
`black`, `gold`, `ochre`, `orange`, `rust`, `red`, `madder`, `rose`, `plum`,
`violet`, `indigo`, `navy`, `blue`, `sky`, `teal`, `green`, `moss`, `olive`,
`brown`.

A draft can define its own colour under one of these names, as long as it does so
before the first place the name is used.

## Grammar

```
file       = { statement }
statement  = "draft" string | "note" string
           | ("shafts" | "treadles" | "ends" | "picks" | "maxfloat" | "layers") number
           | "shed" ("rising" | "sinking")
           | ("colour" | "color") name "=" hex
           | "let" name [ "(" name { "," name } ")" ] "=" sequence
           | ("threading" | "tieup" | "treadling" | "liftplan" | "warp" | "weft") ":" sequence
sequence   = repeat { repeat }
repeat     = together { "*" operand }
together   = range { "+" range }
range      = operand [ ".." operand ] | hex | "(" sequence ")"
operand    = number | name | call
call       = name "(" argument { "," argument } ")"      (no space before the bracket)
argument   = operand "/" operand { "/" operand } | sequence
```

## Limits

A sequence may have at most 100,000 steps, shaft and treadle numbers go up to
1,024, and one repeat may have at most 4,000,000 crossings. All are far beyond any
loom, and they stop a slip of the finger from filling the computer's memory.
