# Nonogram solver — make.fun entry

Compact solver: belief propagation with exact line marginals (banded DP
over block placements, forward/backward sums, incoming message divided
back out) to guide the search, plus depth-first backtracking with exact
propagation for the cells belief alone cannot settle.

Reads every instance under `MAKEFUN_INPUT_DIR/<id>/puzzle.txt` (first line
`W H`, then H row clues, then W column clues; an empty clue line is `0`)
and writes `MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (H lines of W
characters, `#` filled, `.` empty). Single-puzzle mode:
`node main.ts puzzle.txt` prints the grid.

All cutoffs are fixed work budgets — the solver never reads the clock and
uses no randomness, so repeated runs produce byte-identical output.

Run: `node main.ts` (Node 22, standard library only).
