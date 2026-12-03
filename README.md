# Nonogram solver — make.fun entry

Reads `puzzle.txt` (first line `W H`, then H row clues, then W column clues;
an empty clue line is `0`), writes `solution.txt` (H lines of W characters,
`#` filled, `.` empty).

Method: exact line solving by boolean DP over block placements, iterated
row/column propagation to a fixed point; probing (each undecided cell tried
both ways, contradictions ruled out, agreements merged); depth-first search
over the most constrained line with probing at every node.

Run: `node main.mjs` (Node 22, standard library only).
