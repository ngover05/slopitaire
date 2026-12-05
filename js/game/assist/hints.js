/* Slopitaire — move hints. */
'use strict';

let hintT = null;   // clears the hint highlight

function findVariantHints() {
  const out = [];
  const tabRefs = G.tab.map((_, i) => ({ t: 'tab', i }));
  if (G.variant === 'spider') {
    G.tab.forEach((p, i) => {
      const fu = p.findIndex((c) => c.up);
      if (fu < 0) return;
      for (let idx = fu; idx < p.length; idx++) {
        const seq = movableFrom(p[idx]);
        if (!seq) continue;
        const reveals = idx === fu && fu > 0;
        for (const ref of tabRefs) {
          if (ref.i === i || !canDrop(seq, ref)) continue;
          const q = G.tab[ref.i], top = q[q.length - 1];
          const sameSuit = top && top.suit === seq[0].suit;
          const breaksLink = idx > fu && p[idx - 1].rank === seq[0].rank + 1 && p[idx - 1].suit === seq[0].suit;
          if (breaksLink && !sameSuit) continue;
          let pri = 0;
          if (!q.length) pri = reveals ? 55 : idx === 0 ? 0 : 20;
          else if (sameSuit) pri = reveals ? 95 : breaksLink ? 0 : 85;
          else pri = reveals ? 75 : idx === 0 ? 45 : 35;
          if (pri) out.push({ src: { t: 'tab', i }, idx, dst: ref, pri });
        }
      }
    });
    if (G.stock.length && G.tab.every((p) => p.length)) out.push({ draw: true, pri: 10 });
  } else if (G.variant === 'freecell') {
    const tops = [];
    G.tab.forEach((p, i) => { if (p.length) tops.push({ src: { t: 'tab', i }, idx: p.length - 1, c: p[p.length - 1] }); });
    G.cells.forEach((p, i) => { if (p.length) tops.push({ src: { t: 'cell', i }, idx: 0, c: p[0] }); });
    for (const t of tops) { const d = foundTarget(t.c); if (d) out.push({ src: t.src, idx: t.idx, dst: d, pri: 100 - t.c.rank }); }
    G.cells.forEach((p, k) => {
      if (!p.length) return;
      for (const ref of tabRefs) if (G.tab[ref.i].length && canDrop(p, ref)) { out.push({ src: { t: 'cell', i: k }, idx: 0, dst: ref, pri: 70 }); break; }
    });
    G.tab.forEach((p, i) => {
      for (let idx = 0; idx < p.length; idx++) {
        const seq = movableFrom(p[idx]);
        if (!seq) continue;
        for (const ref of tabRefs) {
          if (ref.i === i || !G.tab[ref.i].length || !canDrop(seq, ref)) continue;
          const freed = idx > 0 ? p[idx - 1] : null;
          out.push({ src: { t: 'tab', i }, idx, dst: ref, pri: !freed ? 65 : foundTarget(freed) ? 80 : 50 });
          break;
        }
      }
      const free = G.cells.findIndex((q) => !q.length);
      if (free >= 0 && p.length >= 2 && foundTarget(p[p.length - 2])) out.push({ src: { t: 'tab', i }, idx: p.length - 1, dst: { t: 'cell', i: free }, pri: 60 });
    });
    const empty = G.tab.findIndex((p) => !p.length);
    if (empty >= 0) {
      G.tab.forEach((p, i) => {
        if (p.length < 2) return;
        for (let idx = 1; idx < p.length; idx++) {
          if (movableFrom(p[idx]) && canDrop(p.slice(idx), { t: 'tab', i: empty })) { out.push({ src: { t: 'tab', i }, idx, dst: { t: 'tab', i: empty }, pri: 30 }); break; }
        }
      });
    }
  } else if (G.variant === 'pyramid') {
    const av = pyrAvail();
    av.forEach((a) => { if (a.c.rank === 13) out.push({ src: a.ref, idx: pileOf(a.ref).length - 1, dst: { t: 'found', i: 0 }, pri: 100 }); });
    for (let x = 0; x < av.length; x++) {
      for (let y = x + 1; y < av.length; y++) {
        if (av[x].c.rank + av[y].c.rank !== 13) continue;
        const waste = av[x].ref.t === 'waste' || av[y].ref.t === 'waste';
        const a = waste && av[x].ref.t === 'waste' ? av[y] : av[x], b = a === av[x] ? av[y] : av[x];
        out.push({ src: a.ref, idx: pileOf(a.ref).length - 1, dst: b.ref, pri: waste ? 80 : 90 });
      }
    }
    if (G.stock.length || (G.waste.length && canRecycle())) out.push({ draw: true, pri: 10 });
  } else if (G.variant === 'tripeaks') {
    const top = G.waste[G.waste.length - 1];
    for (let i = 0; i < 28; i++) {
      const p = G.pyr[i];
      if (p.length && p[0].up && pyrExposed(i) && top && tpAdjacent(p[0], top)) out.push({ src: { t: 'pyr', i }, idx: 0, dst: { t: 'waste', i: 0 }, pri: 60 + (3 - VS.TP_ROW[i]) * 5 });
    }
    if (G.stock.length) out.push({ draw: true, pri: 10 });
  }
  return out.sort((a, b) => b.pri - a.pri);
}
// The first move of a solver-found winning line, as a hint. The heuristic list below skips "quiet" moves (e.g.
// shifting Q-J-10 between two kings), so when the only winning line starts with one it would suggest a draw —
// and in draw-3 a draw regroups the stock for good, which can turn a winnable game into a lost one.
// The search runs in the analysis worker so it never blocks input. It may pre-empt a loss check (which retries
// itself), but never a deal search or the autopilot's own plan; then the heuristics are used instead.
//
// Successive hints must follow ONE line. Planning from scratch on every press let quiet moves ping-pong: from P the
// first winning line found might start "Q-J-10 from A to B", and from there the first one found might start "back
// from B to A", since P is still winnable. So:
//  - the last plan is kept, indexed by the position each step is played from; while the table is on that line the
//    next step is handed out without searching (one search never repeats a position, so it cannot loop);
//  - when the player has left the line, the new search must avoid the positions they passed through since their
//    last real progress, so it cannot steer them straight back (the solver drops the list if nothing else wins).
const HINT_PLAN_NODES = 40000;   // per pass; plan() may run a pruned pass and a full pass
const HINT_AVOID_MAX = 120;      // most recent positions passed to the solver as off-limits
let hintPlan = null;             // { game, steps: Map<position key, plan step> }

// Position key shared by the live table and solver-replayed states (the solver caps face-down counts at length-1).
function posKey(st) {
  const dn = st.t.map((col, i) => (col.length ? Math.min(st.dn[i], col.length - 1) : 0));
  return JSON.stringify([st.t, dn, st.f, st.s, st.w, st.p]);
}
// An undo snapshot as a solver state.
function snapSolverState(s) {
  const up = new Set(s.up);
  const f = [0, 0, 0, 0];
  s.found.forEach((p) => { if (p.length) f[cards[p[0]].suit] = p.length; });
  return {
    t: s.tab.map((p) => p.slice()),
    dn: s.tab.map((p) => { const k = p.findIndex((id) => up.has(id)); return k < 0 ? p.length : k; }),
    f, s: s.stock.slice(), w: s.waste.slice(), p: s.passes,
  };
}
// Positions the player was in since their last real progress (a card to a foundation or turned face up).
function recentPositions(cur) {
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const fSum = sum(cur.f), dSum = sum(cur.dn);
  const out = [];
  for (let k = G.history.length - 1; k >= 0 && out.length < HINT_AVOID_MAX; k--) {
    const st = snapSolverState(G.history[k]);
    if (sum(st.f) !== fSum || sum(st.dn) !== dSum) break;
    out.push(st);
  }
  return out;
}
function rememberPlan(game, from, plan) {
  const states = Solver.trace ? Solver.trace(from, plan, game.draw) : null;
  if (!states) { hintPlan = null; return; }
  const steps = new Map();
  states.forEach((st, i) => {
    const key = posKey(st);
    if (!steps.has(key)) steps.set(key, plan[i]);
    // the solver's recycle step also draws; the game recycles on one click and draws on the next
    if (plan[i][0] === 5) {
      const mid = { t: st.t, dn: st.dn, f: st.f, s: st.w.slice().reverse(), w: [], p: st.p + 1 };
      const mk = posKey(mid);
      if (!steps.has(mk)) steps.set(mk, [4]);
    }
  });
  hintPlan = { game, steps };
}
// TriPeaks and Pyramid hints also come from a solver-found winning line. The rule-of-thumb list in
// findVariantHints() only checks that a move is legal, and in these games one wrong play can make a deal
// unwinnable (in TriPeaks, following those hints threw away about two winnable deals in three), which the loss check
// then reports as a deadlock right after the player took the hint. As in Klondike the last line is kept, indexed
// by position, and handed out step by step while the table stays on it. Every move here removes a card or turns the
// stock, so successive plans cannot ping-pong. FreeCell and Spider still use the rule-of-thumb hints.
const HINT_VPLAN = { tripeaks: { limit: 400000, ms: 1500 }, pyramid: { limit: 200000, ms: 1500 } };
let vhintPlan = null;            // { game, steps: Map<position key, plan step> }
const vposKey = (st) => JSON.stringify([st.p, st.s, st.w, st.pass || 0]);
// The variantState() position after one solver step, made the way the game makes it.
function vplanStep(st, m) {
  const n = { p: st.p.slice(), s: st.s.slice(), w: st.w.slice(), pass: st.pass };
  const take = (a) => { if (a < 0) n.w.pop(); else n.p[a] = -1; };
  switch (m[0]) {
    case 't': n.w.push(n.p[m[1]]); n.p[m[1]] = -1; break;
    case 'k': take(m[1]); break;
    case 'p': take(m[1]); take(m[2]); break;
    case 'd': n.w.push(n.s.pop()); break;
    case 'r': n.s = n.w.reverse(); n.w = []; n.pass++; break;
    default: break;
  }
  return n;
}
// One TriPeaks / Pyramid solver step as a hint for the live table, or null if it does not apply.
function variantStepHint(m) {
  if (!m) return null;
  const top = (p) => p[p.length - 1];
  const ref = (a) => (a < 0 ? { t: 'waste', i: 0 } : { t: 'pyr', i: a });
  const free = (r) => { const c = top(pileOf(r) || []); return c && pyrAvailable(c) ? c : null; };
  switch (m[0]) {
    case 't': {
      const p = G.pyr[m[1]], w = top(G.waste);
      return p && p.length && pyrExposed(m[1]) && w && tpAdjacent(p[0], w) ? { src: ref(m[1]), idx: 0, dst: ref(-1) } : null;
    }
    case 'k': {
      const r = ref(m[1]), c = free(r);
      return c && c.rank === 13 ? { src: r, idx: pileOf(r).length - 1, dst: { t: 'found', i: 0 } } : null;
    }
    case 'p': {
      const a = ref(m[1]), b = ref(m[2]), ca = free(a), cb = free(b);
      return ca && cb && ca.rank + cb.rank === 13 ? { src: a, idx: pileOf(a).length - 1, dst: b } : null;
    }
    case 'd': return G.stock.length ? { draw: true } : null;
    case 'r': return !G.stock.length && G.waste.length && canRecycle() ? { draw: true } : null;
    default: return null;
  }
}
async function planVariantHint() {
  const budget = HINT_VPLAN[G.variant];
  if (!budget || G.difficulty === 'auto') return null;
  const game = G, cur = variantState();
  if (vhintPlan && vhintPlan.game === game) {
    const h = variantStepHint(vhintPlan.steps.get(vposKey(cur)));
    if (h) return h;
  }
  const bt = Analyzer.busyType();
  if (bt && bt !== 'analyze') return null;
  let plan = null;
  try { plan = await Analyzer.vplan(game.variant, cur, Object.assign(variantOpt(), budget, { winOnly: true })); } catch (e) { return null; }
  if (!Array.isArray(plan) || !plan.length) return null;
  const steps = new Map();
  let st = cur;
  for (const m of plan) {
    const k = vposKey(st);
    if (!steps.has(k)) steps.set(k, m);
    st = vplanStep(st, m);
  }
  vhintPlan = { game, steps };
  return game === G ? variantStepHint(plan[0]) : null;
}
// When no winning line turns up within the hint budget (Pyramid with few redeals can need ~1M positions, too much
// memory for a hint), the rule-of-thumb hints are checked instead: each one's resulting position goes to the fast
// exhaustive search, and hints proven to lose are dropped (all of them are kept if every one loses).
const HINT_SAFE = { limit: 1000000, ms: 450 };   // per candidate
function hintAsStep(h) {
  if (h.draw) return G.stock.length ? ['d'] : ['r'];
  const idx = (r) => (r.t === 'waste' ? -1 : r.i);
  if (G.variant === 'tripeaks') return ['t', h.src.i];
  return h.dst.t === 'found' ? ['k', idx(h.src)] : ['p', idx(h.src), idx(h.dst)];
}
async function dropLosingHints(list) {
  if (!HINT_VPLAN[G.variant] || G.difficulty === 'auto' || list.length < 2) return list;
  const bt = Analyzer.busyType();
  if (bt && bt !== 'analyze') return list;
  const cur = variantState();
  let res = null;
  try { res = await Analyzer.vsafe(G.variant, list.map((h) => vplanStep(cur, hintAsStep(h))), Object.assign(variantOpt(), HINT_SAFE)); } catch (e) { return list; }
  if (!Array.isArray(res) || res.length !== list.length) return list;
  const keep = list.filter((_, k) => res[k] !== 'lose');
  return keep.length ? keep : list;
}
// The solver's next move for the current position as a hint, or null (then the heuristics are used).
async function planHint() {
  if (G.variant !== 'klondike') return planVariantHint();
  if (G.difficulty === 'auto' || !Solver.plan) return null;
  const game = G, cur = solverState();
  if (hintPlan && hintPlan.game === game) {
    const step = hintPlan.steps.get(posKey(cur));
    const h = step && planStepHint([step]);
    if (h) return h;
  }
  const bt = Analyzer.busyType();
  if (bt && bt !== 'analyze') return null;
  let plan = null;
  try { plan = await Analyzer.plan(cur, game.draw, passLimit(), HINT_PLAN_NODES, recentPositions(cur)); } catch (e) { return null; }
  if (!Array.isArray(plan) || !plan.length) return null;
  rememberPlan(game, cur, plan);
  // the caller drops the hint if the table changed during the search; the plan is kept, indexed by position
  return game === G ? planStepHint(plan) : null;
}
// Turn the first step of a solver plan into a hint for the current position, or null if it does not apply.
function planStepHint(plan) {
  const m = plan && plan[0];
  if (!m) return null;
  const top = (p) => p[p.length - 1];
  switch (m[0]) {
    case 0: {
      const p = G.tab[m[1]], d = p && p.length && foundTarget(top(p));
      return d ? { src: { t: 'tab', i: m[1] }, idx: p.length - 1, dst: d } : null;
    }
    case 1: {
      const d = G.waste.length && foundTarget(top(G.waste));
      return d ? { src: { t: 'waste', i: 0 }, idx: G.waste.length - 1, dst: d } : null;
    }
    case 2: {
      const p = G.tab[m[1]], dst = { t: 'tab', i: m[3] };
      const seq = p && p[m[2]] && p[m[2]].up && movableFrom(p[m[2]]);
      return seq && canDrop(seq, dst) ? { src: { t: 'tab', i: m[1] }, idx: m[2], dst } : null;
    }
    case 3: {
      const dst = { t: 'tab', i: m[1] };
      return G.waste.length && canDrop([top(G.waste)], dst) ? { src: { t: 'waste', i: 0 }, idx: G.waste.length - 1, dst } : null;
    }
    case 4: case 5: return { draw: true };
    case 6: {
      const fi = G.found.findIndex((p) => p.length && p[0].suit === m[1]), dst = { t: 'tab', i: m[2] };
      const fp = G.found[fi];
      return fp && canDrop([top(fp)], dst) ? { src: { t: 'found', i: fi }, idx: fp.length - 1, dst } : null;
    }
    default: return null;
  }
}
function findHints() {
  if (G.variant !== 'klondike') return findVariantHints();
  const out = [];
  const tops = [];
  if (G.waste.length) tops.push({ src: { t: 'waste', i: 0 }, idx: G.waste.length - 1 });
  G.tab.forEach((p, i) => { if (p.length) tops.push({ src: { t: 'tab', i }, idx: p.length - 1 }); });
  for (const t of tops) {
    const c = pileOf(t.src)[t.idx], d = foundTarget(c);
    if (d) out.push({ ...t, dst: d, pri: 100 - c.rank });
  }
  G.tab.forEach((p, i) => {
    const fu = p.findIndex((c) => c.up); if (fu < 0) return;
    for (let idx = fu; idx < p.length; idx++) {
      const seq = p.slice(idx);
      let pri = 0;
      if (idx === fu && fu > 0) pri = 80;
      else if (idx === 0) pri = 30;
      else if (foundTarget(p[idx - 1])) pri = 60;
      if (!pri) continue;
      for (let j = 0; j < 7; j++) {
        if (j === i || !canDrop(seq, { t: 'tab', i: j })) continue;
        if (idx === 0 && !G.tab[j].length) continue;
        out.push({ src: { t: 'tab', i }, idx, dst: { t: 'tab', i: j }, pri });
        break;
      }
    }
  });
  if (G.waste.length) {
    const c = G.waste[G.waste.length - 1];
    for (let j = 0; j < 7; j++) {
      if (!canDrop([c], { t: 'tab', i: j })) continue;
      out.push({ src: { t: 'waste', i: 0 }, idx: G.waste.length - 1, dst: { t: 'tab', i: j }, pri: G.tab[j].length ? 50 : 45 });
      break;
    }
  }
  if (G.stock.length || (G.waste.length && canRecycle())) out.push({ draw: true, pri: 10 });
  return out.sort((a, b) => b.pri - a.pri);
}
function clearHints() {
  clearTimeout(hintT);
  board.querySelectorAll('.hint').forEach((el) => el.classList.remove('hint'));
}
let hintSeq = 0;   // drops a pending hint when the button is pressed again
async function hint() {
  if (!G || G.won || G.lost || busy) return;
  noteActivity();
  const d = DIFF[G.difficulty];
  if (d.hints === 0) {
    toast('Hints are off in Hard mode ✧');
    Sound.sfx.invalid();
    PopupFX?.float(DOM.btnHint, 'HINTS OFF', { kind: 'warn', tag: 'HARD MODE', important: true });
    Companion.react('hintNone');
    return;
  }
  if (d.hints !== Infinity && G.hintsLeft <= 0) {
    toast('No hints left this game (｡•́︿•̀｡)');
    Sound.sfx.invalid();
    PopupFX?.float(DOM.btnHint, '0 HINTS', { kind: 'warn', important: true });
    Companion.react('hintNone');
    return;
  }
  const tok = ++hintSeq, game = G, step = gameStepSeq;
  const planned = await planHint();
  if (tok !== hintSeq || G !== game || step !== gameStepSeq || G.won || G.lost || busy) return;
  const list = planned ? [planned] : G.variant === 'klondike' ? findHints() : await dropLosingHints(findHints());
  // the position changed (or the button was pressed again) while the worker searched
  if (tok !== hintSeq || G !== game || step !== gameStepSeq || G.won || G.lost || busy) return;
  if (!list.length) {
    Companion.react('noMoves'); Sound.sfx.invalid();
    PopupFX?.float(DOM.btnHint, 'NO MOVES', { kind: 'warn', important: true });
    toast(d.undo ? 'No moves left… try Undo or a New game' : 'No moves left… time for a New game ✿');
    return;
  }
  if (d.hints !== Infinity) G.hintsLeft--;
  const h = planned || list[G.hintIdx % list.length];
  if (!planned) G.hintIdx++;
  clearHints();
  let targetEl = null;
  if (h.draw) {
    targetEl = G.stock.length ? G.stock[G.stock.length - 1].el : slots.stock;
    targetEl.classList.add('hint');
    if (G.variant === 'spider') G.stock.slice(-10).forEach((c) => c.el.classList.add('hint'));
  } else {
    const seq = pileOf(h.src).slice(h.idx);
    seq.forEach((c) => c.el.classList.add('hint'));
    const dp = pileOf(h.dst);
    targetEl = dp.length ? dp[dp.length - 1].el : slotEl(h.dst);
    targetEl.classList.add('hint');
    targetEl = seq[0]?.el || targetEl;
  }
  Sound.sfx.hint();
  PopupFX?.float(targetEl, '✧ HINT', {
    kind: 'info',
    tag: d.hints === Infinity ? 'GUIDE' : `${G.hintsLeft} LEFT`,
    important: true,
  });
  Companion.react('hint');
  hintT = setTimeout(clearHints, 1800);
  updateHUD(); saveGame();
}
