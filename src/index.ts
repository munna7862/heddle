/** The library: everything the command line and the playground are built from. */
export { check, describeCloth, describeFloat, describeTabby, repeats, type LongestFloats, type Problem, type Report } from "./core/checks.ts";
export { clothSize, colourCounts, liftPlan, pickRepeat, type Colour, type Draft, type NumberSet } from "./core/draft.ts";
export { findFloats, type Float } from "./core/floats.ts";
export { Grid, GridError } from "./core/grid.ts";
export { findLayers, type Layer } from "./core/layers.ts";
export { draftFromGrid, reduceTreadles, type Reduction } from "./core/solve.ts";
export { whyTooBig } from "./core/limits.ts";
export { weave } from "./core/weave.ts";
export { writeSteps } from "./io/steps.ts";
export { drawCloth, drawDraft, type SvgOptions } from "./io/svg.ts";
export { colourCloth, textDraft } from "./io/terminal.ts";
export { clothWindow, MAX_VIEW, windowOf, type ViewOptions, type Window } from "./io/view.ts";
export { decodeText, readWif, WifError, type WifResult } from "./io/wif-read.ts";
export { writeWif } from "./io/wif-write.ts";
export { compile, type Compilation } from "./lang/compiler.ts";
export { formatDiagnostic, positionAt, type Diagnostic, type Position, type Span } from "./lang/diagnostics.ts";
export { toSource } from "./lang/emit.ts";
