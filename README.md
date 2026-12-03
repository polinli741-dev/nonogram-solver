# Nonogram solver — make.fun entry

Reads `puzzle.txt` (first line `W H`, then H row clues, then W column clues;
an empty clue line is `0`), writes `solution.txt` (H lines of W characters,
`#` filled, `.` empty). In batch mode it reads every instance under
`MAKEFUN_INPUT_DIR/<id>/puzzle.txt` and writes
`MAKEFUN_OUTPUT_DIR/<id>/solution.txt`.

Method: probability-guided exact search first — log-odds messages are passed
between rows and columns (each line's forward/backward DP sums over all legal
placements, with the incoming message divided back out), cells are branched
on in order of confidence, and only exact propagation decides feasibility.
If the search budget runs out, a Divide-and-Concur / RRR iteration on a real
grid takes over (row and column projections via banded DP), and remaining
small conflicts are repaired exactly inside a growing frozen window.

All cutoffs are fixed work/iteration budgets — the solver never reads the
clock, so repeated runs produce byte-identical output.

Run: `node main.ts` (Node 22, standard library only).
