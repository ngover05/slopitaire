# Solver speedups from Blake & Gent's Solvitaire

Source: Charlie Blake & Ian Gent, "The Winnability of Klondike Solitaire and Many Other Patience Games"
(arXiv 1906.12314, v5, Aug 2024). Their solver is called Solvitaire.

Status: everything proposed here is implemented. The Klondike parts of changes 1–4 are in
`js/solver/klondike-solver.js`. The FreeCell and Pyramid parts, the Pyramid king rule and the FreeCell typed-array
search are in `js/solver/variant-solver.js`. See the two results sections below.

## Klondike results in slopitaire

Checked against the previous solver on 5,744 mid-game positions from random lines of play (30 deals each in draw-1
unlimited, draw-3 unlimited, draw-1 one pass, draw-3 three passes). Every disagreement would have been settled by an
independent exhaustive search with no prunings; there were none.

| | draw-1 ∞ | draw-3 ∞ | draw-1, 1 pass | draw-3, 3 passes |
|---|---|---|---|---|
| `analyze()` time (all positions, 1.5 s cap each) | 103.7 s → 30.2 s | 118.2 s → 22.5 s | 44.8 s → 14.7 s | 78.9 s → 11.7 s |
| Positions newly decided (old gave up) | 153 | 149 | 31 | 106 |
| Verdicts lost or wrong | 0 | 0 | 0 | 0 |

- 728 `plan()` lines replayed step by step with a separate rules checker: all legal, all end in a win.
- `progress()` verdicts unchanged on every position checked.
- `rate()` (deal finding) proves more deals winnable within 25,000 nodes: draw-3 Easy 54% → 61%, draw-3 Hard 33% →
  42%. Per-check time is about the same; time per fitting Hard draw-3 deal fell 17.6 → 13.3 ms.
- Node counts shrank, so the thresholds were re-tuned to keep the same share of deals: `GENTLE_NODES` 300 → 110,
  `OBVIOUS_NODES` 150 → 100. Gentle deals stay at ~19% (draw-1) and ~11% (draw-3) of random deals.

Notes on what was built:
- Partial-pile rule (change 1) now runs in `analyze()` and `plan()`'s full pass too, with take-backs allowed. Moving
  every face-up card of a column counts as a whole run. `progress()` still generates every move.
- Safe autoplay (change 2) uses the r-2 / r-3 rule when take-backs are on, and adds the r-1 rule when they are off
  (`rate()`, `plan()`'s fast pass). Take-backs of any card safe to send straight back up are skipped. Draw-3 still
  never auto-plays the waste.
- Suit-free keys (change 3) are used by `rate()` / `solve()` only. `rate(..., exact = true)` turns them off.
- K+ (change 4) replaces draw and recycle steps everywhere, including `progress()` (it is exact). A talon move
  through a recycle is only generated when no recycle-free draw reaches the same card. `plan()` expands each one
  back into the game's `[4]` draw and `[5]` recycle-and-draw steps.


## FreeCell and Pyramid results in slopitaire

Checked against the previous solver on 3,600 mid-game positions: random lines of play, and points 15%, 35% and 60%
along a winning line with and without a few random moves. Pyramid was checked with unlimited, 3 and 2 passes.

| | FreeCell | Pyramid |
|---|---|---|
| Wrong verdicts (`analyze()` or `progress()`) | 0 of 600 | 0 of 3,000 |
| `analyze()` time, random-play positions (250k-position cap) | 27.5 s → 4.0 s | about the same |
| `progress()` time, same positions | 3.4 s → 0.5 s | about the same |
| Positions newly decided at a 250k-position cap | 2 | 318 (unknowns 435 → 117) |
| Exhaustive search speed | 178k → 1.2M positions/s | 6.6M → 3.2M positions/s, but ~3.5× fewer positions |
| `rate()` per deal | 16.6 → 6.0 ms | 12.1 → 11.1 ms (unlimited passes) |
| Fresh deals `rate()` proves winnable | 966 → 997 of 1,000 | 783 → 853 of 1,500 (2 passes: 367 → 471) |

- At the game's own Pyramid loss-check budget (4M positions), unknowns fell 12 → 1 of 160 positions and total time
  16.9 s → 10.1 s.
- The typed-array FreeCell search was also run against the generic search with the same rules: identical verdict and
  identical node count on every position, so it walks the same tree.
- 3,373 `plan()` lines replayed step by step with a separate rules checker: all legal.
- Node counts changed, so thresholds were re-tuned to keep the same share of deals:
  - `DEAL_NODES.freecell` 200 / 1500 → 160 / 750 (gentle 33.3%, tricky 17.7% of random deals).
  - `DEAL_NODES.pyramid` 80 / 300 → 68 / 1200 (gentle ~13% at unlimited passes, tricky 12.9% at 2 passes).
- FreeCell's search is ~7× faster, so its node caps went up with the time per check about the same: loss check
  120k → 800k positions, game review 60k → 400k.

Notes on what was built:
- FreeCell autoplay (change 2) is in `FC.safe`. The typed-array search uses the same rule.
- FreeCell suit-free keys (change 3) are used by `rate()` only: tableau and cell cards are keyed by rank and colour.
  `rate(..., { exact: true })` turns them off.
- Pyramid kings are removed at once everywhere: an exposed king in the pyramid or on top of the waste is the only
  move generated.
- Pyramid K+ (change 4) is used in the exhaustive searches only (`analyze()`, `progress()`, both exact). A talon move
  through a redeal is only generated when no draw without a redeal reaches the same card. In the best-first search
  (`rate()`, `plan()`) K+ made every child score the same, and `rate()` took twice as long per deal with a scrambled
  node distribution, so that search keeps plain draws. Engine moves expand back into the game's `['d']` / `['r']`
  steps.
- FreeCell's new search (`FCX`) covers `analyze()` and `progress()`. `rate()` and `plan()` still use the object-based
  engine in a best-first search; with the changes above `rate()` is 2.8× faster anyway.

## Summary

| Change | Klondike | FreeCell | Spider | Pyramid | TriPeaks |
|---|---|---|---|---|---|
| 1. Partial-pile rule in exhaustive search | ✅ Done | No | No | No | No |
| 2. Wider safe-autoplay rule | ✅ Done | ✅ Done | No | No | No |
| 3. Ignore suit when generating deals | ✅ Done | ✅ Done | No | Already done | Already done |
| 4. Collapse stock draws into single moves (K+) | ✅ Done | No | No | ✅ Done (exhaustive search) | No |

Other ideas that are not from the paper:

- ✅ Pyramid: always remove exposed kings at once.
- ✅ FreeCell: rewrite the exhaustive search engine with typed arrays.

## What the paper's solver does

- **Search:** plain depth-first search with backtracking. It has no ordering heuristic and no iterative deepening. It
  is built to prove that a deal can't be won.
- **Visited positions:** it records every position it has seen. When the table fills, it drops the least recently
  used entry, but never a position on the current line of play. The default table holds 100M entries.
- **Symmetry:** interchangeable places (columns, free cells) are kept sorted, so positions that differ only by their
  order count as one. Turning this off made unresolved Klondike deals rise from 38 to 195.
- **Forced safe moves to the foundations:** a card of rank r goes up at once when:
  - Cards may be taken back off the foundation (Corollary 3): both opposite-colour foundations hold at least r-2
    and the other suit of the same colour holds at least r-3.
  - Cards can't be taken back: the same condition, OR both opposite-colour foundations hold at least r-1.
  - Corollary 2 adds: never take a card back off the foundation if it would be safe to send straight back up.
- **Partial-pile rule** (Section 5.4.2, Theorem 4): part of a built run may move only if the card it uncovers can go
  to a foundation. Moving a whole run is always allowed.
- **Stock:** for games with unlimited redeals, the K+ representation from Bjarnason et al. (2007). Single draws are
  replaced by moves taken directly from any stock or waste card that some sequence of draws can reach.
- **"Streamliners":** optional prunings that can wrongly call a winnable deal unwinnable. A win they find is real.
  - "Suit": suit is left out of the visited-position key.
  - "Smart": run the streamliner first with 10% of the time limit, then the full search.

### Klondike results (10,000 draw-3 deals, one-hour limit, Table 5)

| Setup | Unresolved | Mean CPU |
|---|---|---|
| No forced moves, no partial-pile rule | 481 | 63.1 s |
| Forced safe moves only | 294 | |
| Partial-pile rule only | 92 | |
| Both (default) | 38 | 18.4 s |
| Both + ignore suit | 0 (1 deal wrongly called unwinnable) | 7.7 s |

## What slopitaire already does

`js/solver/klondike-solver.js`:

- **Depth-first search with a visited-position table.** The table stores a 96-bit hash instead of the full position,
  which uses less memory than Solvitaire's keys.
- **Column order ignored.** The per-column hashes are added together, so order doesn't change the key.
- **Forced safe moves**, with a stricter rule than the paper's (see change 2).
- **Small prunings:**
  - A king already at the bottom of a column never moves to an empty column.
  - Only one empty column is tried as a destination.
  - Aces and 2s are never taken back off a foundation.
- **The partial-pile rule**, but only in `rate()` and `plan()`'s fast first pass. It is the `pruned=true` path of
  `genMovesAt` (`:635-643`). `analyze()` and `plan()`'s full pass generate every legal move.

`js/solver/variant-solver.js`:

- FreeCell sorts columns and free cells in its key.
- Spider's exhaustive search (`SPX`) ignores column order once the stock is empty.
- Pyramid and TriPeaks keys already leave suit out. That is exact there, because neither game uses suit.

## Proposed changes

### 1. Partial-pile rule in exhaustive search (Klondike) — ✅ done

- **Change:** use the partial-pile rule in `analyze()` and in `plan()`'s full pass. Keep moves that take a card back
  off the foundation (move type 6), which the pruned path drops today.
- **Expected gain:** this was the largest single gain in the paper: 481 → 92 unresolved deals on its own.
- **Risk:** Theorem 4 does not cover taking cards back off the foundation. The paper used the rule with those moves
  allowed but did not prove that case. The paper also never says whether moving every face-up card off a column
  counts as moving a whole run. The current pruned path treats it that way.
- **Validate:** compare the new and current `analyze()` verdicts on a few thousand seeded mid-game positions.
- **Do not apply to `progress()`.** It asks whether any progress can be made, not whether the deal can be won, so the
  proof doesn't cover it.
- **Effort:** 1–2 h including the check.

### 2. Wider safe-autoplay rule (Klondike, FreeCell) — ✅ done

- ✅ **Klondike** (done) (`safeAt` `:368`, `safeObj` `:412`). Today a card of rank r goes up only if both opposite-colour
  foundations hold r-1 and the partner suit holds r-3. New rule:
  - Cards may be taken back off the foundation (`analyze()`, `plan()` full pass): both opposite-colour foundations
    hold r-2 and the partner suit holds r-3.
  - Cards can't be taken back (`rate()`, pruned pass): the same, OR both opposite-colour foundations hold r-1.
  - Generalise the ace-and-2 ban: never take a card back off the foundation if it would be safe to autoplay.
- ✅ **FreeCell** (done) (`FC.safe`). Today it checks only that the opposite-colour foundations hold
  r-1. FreeCell never takes cards back, so add: OR both opposite-colour foundations hold r-2 and the partner holds r-3.
- **Expected gain:** 481 → 294 in the paper. Slopitaire already uses a narrower rule, so expect less.
- **Effort:** about 30 min for Klondike and 15 min for FreeCell.

### 3. Ignore suit when generating deals (Klondike, FreeCell) — ✅ done (incl. threshold re-tunes)

- **Change:** in `rate()` / `solve()`, hash tableau, stock and waste cards by rank and colour only. Foundations keep
  their suits. FreeCell's `rate()` can do the same.
- **Why the risk is fine here:** it can wrongly call a winnable deal unwinnable, but the deal finder just rejects
  that deal and draws another. Any win it finds is real.
- **Expected gain:** Klondike 18.4 s → 7.7 s mean in the paper. A first-pass summary said FreeCell gained over 40x,
  but that comes from a table (Table 9) that was not read. Treat it as unverified.
- **Catch:** `rate()`'s node count sets deal difficulty, so the `GENTLE_NODES` thresholds need re-tuning.
- **Not for Spider:** its runs depend on suit. In 1-suit Spider, suit is already collapsed.
- **Effort:** about 1 h.

### 4. Collapse stock draws into single moves, K+ (Klondike, Pyramid) — ✅ done

- **Change:** instead of one search step per draw, generate moves straight from every stock or waste card reachable by
  drawing. Searches get much shallower, especially in draw-3.
- ✅ **Klondike** (done):
  - Touches the move encoding, `genMovesAt`, `applyPackedAt`, and pass counting when redeals are limited.
  - `plan()` must expand each collapsed move back into separate draw and recycle steps for hints and Auto.
  - Effort: about a day.
- ✅ **Pyramid** (done, exhaustive search only) (`PYX.genMoves`, `PY.moves`):
  - A pyramid card could pair with any talon card reachable by drawing.
  - Draw-1 means removing a talon card never changes how the rest group, so this is simpler.
  - Effort: about half a day.
- **Not for TriPeaks:** each draw buries the old waste card for good, so every draw is a real choice.
- **Not for Spider:** its deal goes to every column and there is no waste pile.
- **Expected gain:** the paper gives no figure for K+ alone.

## Other ideas (not from the paper)

- ✅ **Pyramid: remove exposed kings at once.** (done) A king never pairs, so removing an exposed king (from the pyramid or the
  waste top) can't hurt. Today the search branches on it as one option among many. About 15 min.
- ✅ **FreeCell: rewrite the search engine.** (done for `analyze()` / `progress()` as `FCX`) It builds a string key, a `Set` entry and fresh arrays for every position.
  The Klondike solver, `SPX` (Spider) and `PYX` (Pyramid) use typed arrays and no allocation per position. Porting
  FreeCell to that style is likely a bigger speedup than anything above. About a day.

## Not worth taking

- **Dropping least-recently-used positions from a full table:** the 25k–250k node budgets never fill the table.
- **Undoing moves instead of copying the position:** copying 488 bytes per step is cheap.
- **Huge tables (100M+ entries):** sized for their research runs on a computing cluster, not an app.

## Suggested order

1. ✅ ~~FreeCell autoplay rule (change 2) and the Pyramid king rule. About 15 min each.~~
2. ✅ ~~Klondike changes 1 and 2, with the verdict-comparison script.~~
3. ✅ ~~Change 3 for deal generation, then re-tune `GENTLE_NODES`.~~
4. ✅ ~~K+ for Pyramid, then Klondike.~~
5. ✅ ~~FreeCell typed-array search.~~
