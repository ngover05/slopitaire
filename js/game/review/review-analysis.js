/* Slopitaire — post-game review: what each move did, and how good it was (solver verdicts + heuristics). */
'use strict';

// Rating tiers, best first. `lost` moves came after the game was already unwinnable and are not rated.
const REVIEW_TIERS = {
  best: { icon: '★', label: "Solver's pick", tone: 'best' },
  good: { icon: '✓', label: 'Good', tone: 'good' },
  inaccuracy: { icon: '~', label: 'Inaccuracy', tone: 'inacc' },
  missed: { icon: '⚠', label: 'Missed chance', tone: 'missed' },
  blunder: { icon: '✗', label: 'Blunder', tone: 'blunder' },
  lost: { icon: '—', label: 'Already lost', tone: 'lost' },
};
// Solver budgets per review position: about half of a live loss check, since a review asks many of them.
const REVIEW_BUDGET = {
  klondike: { limit: 250000, ms: 3000 }, spider: { limit: 200000, ms: 700 }, freecell: { limit: 400000, ms: 1000 },
  pyramid: { limit: 2000000, ms: 1500 }, tripeaks: { limit: 120000, ms: 1500 },
};
const REVIEW_PLAN = { klondike: 65000, variant: { limit: 30000, ms: 900 } };
const MISSED_PRI = 80;   // a hint this strong (foundation play, reveal, pair) was on the table

const cardName = (id) => { const c = cards[id]; return `${Art.RANKS[c.rank - 1]}${SUIT_SYMS[c.suit]}`; };
function pileName(ref, variant) {
  switch (ref.t) {
    case 'tab': return `Col ${ref.i + 1}`;
    case 'found': return variant === 'spider' ? 'Home' : 'Foundation';
    case 'cell': return 'Free cell';
    case 'waste': return 'Waste';
    case 'stock': return 'Stock';
    case 'pyr': return variant === 'tripeaks' ? 'Peaks' : 'Pyramid';
    default: return ref.t;
  }
}

// point every card's pile / idx at the piles in G (layout normally does this; review needs it without layout)
function assignPiles() {
  const set = (p, t, i) => p.forEach((c, k) => { c.pile = { t, i }; c.idx = k; });
  set(G.stock, 'stock', 0); set(G.waste, 'waste', 0);
  G.found.forEach((p, i) => set(p, 'found', i));
  G.tab.forEach((p, i) => set(p, 'tab', i));
  G.cells.forEach((p, i) => set(p, 'cell', i));
  G.pyr.forEach((p, i) => set(p, 'pyr', i));
}
// run fn with G showing snapshot s, then put G back exactly as it was (synchronous, so nothing sees the swap)
function withSnap(s, fn) {
  const keep = snap(), sel = pyrSel;
  restore(s); assignPiles();
  try { return fn(); } finally { restore(keep); assignPiles(); pyrSel = sel; }
}

// where every card sits in a snapshot
function locate(s) {
  const at = new Map();
  const put = (ids, t, i) => (ids || []).forEach((id, k) => at.set(id, { t, i, k }));
  put(s.stock, 'stock', 0); put(s.waste, 'waste', 0);
  (s.found || []).forEach((p, i) => put(p, 'found', i));
  (s.tab || []).forEach((p, i) => put(p, 'tab', i));
  (s.cells || []).forEach((p, i) => put(p, 'cell', i));
  (s.pyr || []).forEach((p, i) => put(p, 'pyr', i));
  return at;
}
// what changed between two consecutive positions: groups of cards that moved from one pile to another
function diffSnaps(a, b) {
  const la = locate(a), lb = locate(b), groups = new Map();
  for (const [id, from] of la) {
    const to = lb.get(id);
    if (!to || (to.t === from.t && to.i === from.i)) continue;
    const key = `${from.t}${from.i}>${to.t}${to.i}`;
    if (!groups.has(key)) groups.set(key, { from: { t: from.t, i: from.i }, to: { t: to.t, i: to.i }, ids: [], ks: [] });
    const g = groups.get(key); g.ids.push(id); g.ks.push(from.k);
  }
  const list = [...groups.values()];
  list.forEach((g) => { const ord = g.ids.map((id, n) => [g.ks[n], id]).sort((x, y) => x[0] - y[0]); g.ids = ord.map((x) => x[1]); delete g.ks; });
  const upA = new Set(a.up || []);
  const flips = (b.up || []).filter((id) => !upA.has(id) && la.get(id)?.t !== 'stock').length;
  const only = (ft, tt) => list.length > 0 && list.every((g) => g.from.t === ft && g.to.t === tt);
  let kind = 'move';
  if (!list.length) kind = 'none';
  else if (only('stock', 'waste')) kind = 'draw';
  else if (only('waste', 'stock')) kind = 'recycle';
  else if (only('stock', 'tab') || (list.some((g) => g.from.t === 'stock' && g.to.t === 'tab') && list.every((g) => g.from.t === 'stock' || g.to.t === 'found'))) kind = 'deal';
  return { kind, groups: list, flips };
}
function groupLabel(g, variant) {
  const n = g.ids.length;
  const cs = n > 1 ? `${cardName(g.ids[0])} to ${cardName(g.ids[n - 1])}` : cardName(g.ids[0]);
  return `${cs} → ${pileName(g.to, variant)}`;
}
function moveLabel(d, variant) {
  if (d.kind === 'none') return 'No change';
  if (d.kind === 'draw') return d.groups[0].ids.length > 1 ? `Draw ×${d.groups[0].ids.length}` : `Draw ${cardName(d.groups[0].ids[0])}`;
  if (d.kind === 'recycle') return 'Recycle the waste';
  if (d.kind === 'deal') return 'Deal a new row';
  const home = d.groups.filter((g) => g.to.t === 'found');
  if (variant === 'pyramid') {
    const ids = home.flatMap((g) => g.ids);
    return ids.length ? `Remove ${ids.map(cardName).join(' + ')}` : groupLabel(d.groups[0], variant);
  }
  if (variant === 'tripeaks') {
    const g = d.groups.find((x) => x.from.t === 'pyr' && x.to.t === 'waste');
    if (g) return `Play ${cardName(g.ids[0])}`;
  }
  if (variant === 'spider' && home.length === d.groups.length) return `Complete a ${SUIT_SYMS[cards[home[0].ids[0]].suit]} run`;
  const homeCards = home.reduce((s, g) => s + g.ids.length, 0);
  if (d.groups.length > 2 && home.length === d.groups.length) return `Auto-finish · ${homeCards} cards home`;
  const main = d.groups.find((g) => g.to.t !== 'found') || d.groups[0];
  const rest = d.groups.filter((g) => g !== main).reduce((s, g) => s + g.ids.length, 0);
  let out = groupLabel(main, variant);
  if (rest) out += variant === 'spider' ? ' · run complete' : ` · +${rest} auto`;
  return out;
}

// heuristic position score: cards home / cleared, minus cards still face-down
function posScore(s, variant) {
  const up = new Set(s.up || []);
  if (variant === 'pyramid' || variant === 'tripeaks') {
    const left = (s.pyr || []).filter((p) => p.length);
    return (28 - left.length) * 10 - left.filter((p) => !up.has(p[0])).length * 3;
  }
  const home = (s.found || []).reduce((n, p) => n + p.length, 0);
  const down = (s.tab || []).reduce((n, p) => n + p.filter((id) => !up.has(id)).length, 0);
  return home * 10 - down * 3;
}

// the first step of a solver line, described in the same terms as diffSnaps (card ids + destination)
function planDesc(variant, m, s) {
  if (!m) return null;
  const top = (p) => (p && p.length ? p[p.length - 1] : null);
  const mv = (card, t, i) => (card == null ? null : { kind: 'move', card, to: { t, i } });
  if (variant === 'klondike') {
    switch (m[0]) {
      case 0: return mv(top(s.tab[m[1]]), 'found');
      case 1: return mv(top(s.waste), 'found');
      case 2: return mv(s.tab[m[1]]?.[m[2]], 'tab', m[3]);
      case 3: return mv(top(s.waste), 'tab', m[1]);
      case 4: return { kind: 'draw' };
      case 5: return { kind: 'recycle' };
      case 6: { const p = s.found.find((q) => q.length && cards[q[0]].suit === m[1]); return mv(top(p), 'tab', m[2]); }
      default: return null;
    }
  }
  switch (m[0]) {
    case 'tt': { const p = s.tab[m[1]]; return p ? mv(p[p.length - m[2]], 'tab', m[3]) : null; }
    case 'tf': return mv(top(s.tab[m[1]]), 'found');
    case 'cf': return mv(s.cells[m[1]]?.[0], 'found');
    case 'ct': return mv(s.cells[m[1]]?.[0], 'tab', m[2]);
    case 'tc': return mv(top(s.tab[m[1]]), 'cell');
    case 'deal': return { kind: 'deal' };
    case 'd': return { kind: 'draw' };
    case 'r': return { kind: 'recycle' };
    case 'k': case 'p': return { kind: 'remove', ids: m.slice(1).map((a) => (a < 0 ? top(s.waste) : s.pyr[a]?.[0])).filter((x) => x != null) };
    case 't': return mv(s.pyr[m[1]]?.[0], 'waste');
    default: return null;
  }
}
// The solver sends safe cards home as part of its own moves, so its line can list a foundation play a step or two
// after the move the player made first. Walk the line's leading steps on a copy of the position: the descriptions
// up to and including the first step that is not a foundation play (at most `max` of them).
function leadSteps(variant, plan, s0, max = 4) {
  const cur = { stock: s0.stock.slice(), waste: s0.waste.slice(), found: s0.found.map((p) => p.slice()),
    tab: s0.tab.map((p) => p.slice()), cells: (s0.cells || []).map((p) => p.slice()), pyr: (s0.pyr || []).map((p) => p.slice()) };
  const out = [];
  for (let j = 0; j < plan.length && j < max; j++) {
    const d = planDesc(variant, plan[j], cur);
    if (!d) break;
    out.push(d);
    if (d.kind !== 'move' || d.to.t !== 'found') break;
    // a card going home: take it off its pile and put it on its suit's foundation
    const from = [cur.waste, ...cur.tab, ...cur.cells].find((p) => p[p.length - 1] === d.card);
    if (!from) break;
    from.pop();
    const suit = cards[d.card].suit;
    const fp = cur.found.find((p) => p.length && cards[p[0]].suit === suit) || cur.found.find((p) => !p.length);
    if (!fp) break;
    fp.push(d.card);
  }
  return out;
}
function planMatches(desc, d) {
  if (!desc) return false;
  if (desc.kind !== 'move' && desc.kind !== 'remove') return desc.kind === d.kind;
  if (desc.kind === 'remove') {
    const got = d.groups.filter((g) => g.to.t === 'found').flatMap((g) => g.ids);
    return got.length === desc.ids.length && desc.ids.every((id) => got.includes(id));
  }
  return d.groups.some((g) => g.ids.includes(desc.card) && g.to.t === desc.to.t
    && (desc.to.i === undefined || desc.to.t === 'found' || desc.to.t === 'cell' || g.to.i === desc.to.i));
}
function descLabel(desc, variant) {
  if (!desc) return '';
  if (desc.kind === 'draw') return 'Draw from the stock';
  if (desc.kind === 'recycle') return 'Recycle the waste';
  if (desc.kind === 'deal') return 'Deal a new row';
  if (desc.kind === 'remove') return `Remove ${desc.ids.map(cardName).join(' + ')}`;
  if (variant === 'tripeaks') return `Play ${cardName(desc.card)}`;
  return `${cardName(desc.card)} → ${pileName(desc.to, variant)}`;
}
// a hint from findHints() in the same terms
function hintDesc(h, s) {
  if (!h) return null;
  if (h.draw) return { kind: s.stock.length ? (G.variant === 'spider' ? 'deal' : 'draw') : 'recycle' };
  const p = pileOf(h.src), c = p[h.idx];
  if (G.variant === 'pyramid') {
    const ids = [c.id];
    if (h.dst.t !== 'found') { const q = pileOf(h.dst); if (q.length) ids.push(q[q.length - 1].id); }
    return { kind: 'remove', ids };
  }
  return { kind: 'move', card: c.id, to: { t: h.dst.t, i: h.dst.i } };
}

// Promise wrappers around the single analysis worker
function reviewVerdict(st) {
  return new Promise((resolve) => {
    const b = REVIEW_BUDGET[G.variant];
    const lite = perfLite() ? 0.5 : 1;
    const job = G.variant === 'klondike'
      ? { id: 'rv', mode: 'solver', state: st.solver, draw: G.draw, maxPasses: passLimit(), limit: Math.round(b.limit * lite), ms: b.ms }
      : { id: 'rv', mode: 'solver', variant: G.variant, state: st.variant, opt: st.opt, limit: Math.round(b.limit * lite), ms: b.ms };
    Analyzer.run(job, (r) => resolve(r && r.id === 'rv' ? r.result : 'unknown'));
  });
}
function reviewPlan(st) {
  if (G.variant === 'klondike') return Analyzer.plan(st.solver, G.draw, passLimit(), REVIEW_PLAN.klondike);
  return Analyzer.vplan(G.variant, st.variant, Object.assign({}, st.opt, REVIEW_PLAN.variant));
}

// Analyse a finished game. positions[0..n] are the positions before each move plus the final one; move i turns
// positions[i-1] into positions[i]. onUpdate(review) fires whenever a rating lands. Returns { cancel }.
function analyzeReview(positions, onUpdate) {
  const variant = G.variant, n = positions.length - 1;
  let cancelled = false;
  // everything that only needs the position itself, gathered up front (synchronous)
  const info = positions.map((s, i) => withSnap(s, () => {
    const st = {
      solver: variant === 'klondike' ? solverState() : null,
      variant: variant === 'klondike' ? null : variantState(),
      opt: variant === 'klondike' ? null : variantOpt(),
    };
    const top = i < n ? findHints()[0] : null;
    return { st, score: posScore(s, variant), hint: top ? { pri: top.pri, desc: hintDesc(top, s) } : null };
  }));
  const moves = [];
  for (let i = 1; i <= n; i++) {
    const d = diffSnaps(positions[i - 1], positions[i]);
    moves.push({ i, diff: d, label: moveLabel(d, variant), t: positions[i - 1].t || 0, rating: null, unsure: false, suggest: null, suggestLabel: '' });
  }
  const verdict = new Array(n + 1).fill(null);
  const review = { variant, moves, verdict, done: false, progress: 0, summary: null };

  function rate(k) {
    const m = moves[k - 1], vb = verdict[k - 1], va = verdict[k];
    const delta = info[k].score - info[k - 1].score;
    const pick = (m.lead || []).some((x) => planMatches(x, m.diff));
    const h = info[k - 1].hint;
    const missed = h && h.pri >= MISSED_PRI && delta <= 0 && !planMatches(h.desc, m.diff);
    if (vb === 'lose') m.rating = 'lost';
    else if (vb === 'win' && va === 'lose') m.rating = 'blunder';
    else if (pick) m.rating = 'best';
    else if (delta < 0) m.rating = 'inaccuracy';
    else if (missed) m.rating = 'missed';
    else m.rating = 'good';
    m.unsure = m.rating !== 'lost' && m.rating !== 'blunder' && (vb !== 'win' || va === 'unknown');
    if (m.rating === 'missed' && !m.suggest) { m.suggest = h.desc; }
    m.suggestLabel = m.rating !== 'best' && m.suggest ? descLabel(m.suggest, variant) : '';
  }
  function summarize() {
    const counts = {};
    Object.keys(REVIEW_TIERS).forEach((k) => { counts[k] = 0; });
    moves.forEach((m) => { if (m.rating) counts[m.rating]++; });
    const rated = moves.filter((m) => m.rating && m.rating !== 'lost').length;
    const blunder = moves.find((m) => m.rating === 'blunder');
    review.summary = {
      counts, rated,
      accuracy: rated ? Math.round(((counts.best + counts.good) / rated) * 100) : null,
      noReturn: blunder ? blunder.i : null, undos: G.undos || 0,
      // the solver could not pin the exact move: the win was lost somewhere in this span of moves
      noReturnRange: !blunder && bound.lo >= 0 && bound.hi <= n && bound.hi - bound.lo > 1 ? [bound.lo + 1, bound.hi] : null,
    };
  }

  async function verdicts() {
    if (G.won) { bound.lo = n; fillVerdicts(); return; }
    const ask = async (i) => {
      if (verdict[i]) return verdict[i];
      const r = await reviewVerdict(info[i].st);
      if (cancelled) return 'unknown';
      verdict[i] = r === 'win' ? 'win' : r === 'lose' ? 'lose' : 'unknown';
      return verdict[i];
    };
    // lost games end in a dead position (a "stuck" loss is a dead position too)
    if (G.lost) verdict[n] = 'lose'; else await ask(n);
    if (verdict[n] === 'lose') bound.hi = n;
    // an unproven end: rate on heuristics, leaving the verdicts open for the plan pass to settle
    if (cancelled || verdict[n] !== 'lose') { fillVerdicts(); return; }
    const v0 = await ask(0);
    if (v0 === 'lose') bound.hi = 0;
    if (v0 !== 'win') { fillVerdicts(); return; }
    // winnable at the start, dead at the end: find the first dead position (winnability only falls along one line)
    let lo = 0, hi = n;
    while (hi - lo > 1 && !cancelled) {
      const mid = (lo + hi) >> 1;
      let r = await ask(mid), at = mid;
      // too big to settle: probe the neighbours for a position the solver can decide
      for (let d = 1; r === 'unknown' && d <= 4 && !cancelled; d++) {
        for (const j of [mid + d, mid - d]) {
          if (j <= lo || j >= hi) continue;
          r = await ask(j); at = j;
          if (r !== 'unknown') break;
        }
      }
      if (r === 'win') lo = at;
      else if (r === 'lose') hi = at;
      else break;
    }
    bound.lo = lo; bound.hi = hi;
    fillVerdicts();
  }
  // everything up to the last winnable position is winnable, everything from the first dead one is dead
  const bound = { lo: -1, hi: n + 1 };
  function fillVerdicts() {
    for (let i = 0; i <= n; i++) {
      if (i <= bound.lo) verdict[i] = 'win';
      else if (i >= bound.hi) verdict[i] = 'lose';
      else if (verdict[i] !== 'win' && verdict[i] !== 'lose') verdict[i] = 'unknown';
    }
  }

  (async () => {
    await verdicts();
    if (cancelled) return;
    for (let k = 1; k <= n; k++) rate(k);   // provisional, before any solver line is known
    summarize(); onUpdate(review);
    for (let k = 1; k <= n && !cancelled; k++) {
      if (verdict[k - 1] !== 'lose' && moves[k - 1].diff.kind !== 'none') {
        let plan = null;
        try { plan = await reviewPlan(info[k - 1].st); } catch (e) { plan = null; }
        if (cancelled) return;
        const lead = Array.isArray(plan) && plan.length ? leadSteps(variant, plan, positions[k - 1]) : [];
        moves[k - 1].suggest = lead[0] || null;
        moves[k - 1].lead = lead;
        // a Klondike plan is always a complete winning line, so it proves this position (and all before it) winnable
        if (variant === 'klondike' && Array.isArray(plan) && k - 1 > bound.lo && k - 1 < bound.hi) {
          bound.lo = k - 1; fillVerdicts();
          for (let j = 1; j < k; j++) rate(j);
        }
      }
      rate(k);
      if (bound.lo + 1 === bound.hi && bound.hi <= n) rate(bound.hi);
      review.progress = k / n;
      summarize(); onUpdate(review);
    }
    review.done = true; review.progress = 1;
    summarize(); onUpdate(review);
  })();

  return { review, cancel() { cancelled = true; Analyzer.stop(); } };
}
