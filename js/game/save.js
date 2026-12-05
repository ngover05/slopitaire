/* Slopitaire — saving and resuming the game in progress. */
'use strict';

// The played line (one snapshot per move) is the bulk of a save. Stored whole, a long Spider game outgrew the
// cloud sync's 512 KB body limit (every sync then failed) and strained localStorage, so it is saved as deltas:
// the first snapshot in full, then only what each move changed: whole piles by index, and card sets (face-up,
// homed, linked) as added / removed ids. The undo history is the tail of the same line, so it is not saved twice.
const LINE_PILES = ['found', 'tab', 'cells', 'pyr'], LINE_SETS = ['up', 'homed', 'linked'];
const sameIds = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
function packLine(line) {
  let prev = null;
  return line.map((s) => {
    if (!prev) { prev = s; return s; }
    const d = {};
    for (const k of Object.keys(s)) {
      const a = s[k], b = prev[k];
      if (LINE_PILES.includes(k) && Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
        const ch = {};
        let any = false;
        a.forEach((p, i) => { if (!sameIds(p, b[i])) { ch[i] = p; any = true; } });
        if (any) d[k] = ch;
      } else if (LINE_SETS.includes(k) && Array.isArray(a) && Array.isArray(b)) {
        const had = new Set(b), has = new Set(a);
        const add = a.filter((x) => !had.has(x)), rem = b.filter((x) => !has.has(x));
        if (add.length || rem.length) d[k] = { a: add, r: rem };
      } else if (Array.isArray(a) ? !sameIds(a, b) : a !== b) d[k] = a;
    }
    prev = s;
    return { d };
  });
}
function unpackLine(packed) {
  let prev = null;
  const out = [];
  for (const e of packed) {
    if (!e || typeof e !== 'object') return null;
    if (!e.d) { prev = e; out.push(e); continue; }
    if (!prev) return null;
    const s = Object.assign({}, prev);
    for (const k of Object.keys(e.d)) {
      const v = e.d[k];
      if (LINE_PILES.includes(k) && v && !Array.isArray(v) && typeof v === 'object') {
        s[k] = (prev[k] || []).slice();
        for (const i of Object.keys(v)) s[k][i] = v[i];
      } else if (LINE_SETS.includes(k) && v && !Array.isArray(v) && typeof v === 'object') {
        const rem = new Set(v.r || []);
        s[k] = (prev[k] || []).filter((x) => !rem.has(x)).concat(v.a || []);
        if (k === 'up') s[k].sort((x, y) => x - y);   // snap() lists face-up cards in id order
      } else s[k] = v;
    }
    prev = s;
    out.push(s);
  }
  return out;
}

function saveGame() {
  if (!G) return;
  if (G.won || (G.lost && !DIFF[G.difficulty].undo)) { Store.set('save', null); return; }
  Store.set('save', {
    v: 1, variant: G.variant, suits: G.suits, difficulty: G.difficulty, draw: G.draw, deck: G.deck, seed: G.seed, verified: G.verified,
    state: snap(), elapsed: G.elapsed, started: G.started, hintsLeft: G.hintsLeft === Infinity ? -1 : G.hintsLeft,
    maxChain: G.maxChain || 0, halfwaySaid: !!G.halfwaySaid, almostSaid: !!G.almostSaid, bestRun: G.bestRun || 0,
    medals: G.medals ? [...G.medals] : [],
    // the undo history is always the tail of the line (pushHistory / undo move both together)
    histLen: G.history.length,
    lineZ: packLine(G.line), undos: G.undos || 0,
    daily: G.daily || null,
  });
}
function loadGame(sv) {
  dealToken++;
  closeReview(true);
  Analyzer.stop();
  busy = false;
  DOM.shuffleNote.classList.add('hidden');
  autoPaused = false;
  const variant = VARIANTS[sv.variant] ? sv.variant : 'klondike';
  G = newState(sv.difficulty, sv.draw, sv.deck, sv.seed, sv.verified, variant, sv.suits || 1);
  board.classList.remove('lost');
  enterVariant(variant, G.suits);
  cards.forEach((c) => c.el.classList.remove('covered', 'selected'));
  restore(sv.state);
  gameStepSeq++; resetAutoPlan();
  G.elapsed = sv.elapsed || 0; G.started = !!sv.started;
  const line = Array.isArray(sv.lineZ) ? unpackLine(sv.lineZ) : null;
  if (line) {
    G.line = line;
    const n = Math.min(line.length, 400, typeof sv.histLen === 'number' ? sv.histLen : line.length);
    G.history = line.slice(line.length - n).map((s) => { const h = Object.assign({}, s); delete h.t; return h; });
  } else {
    // older saves kept the history and the full line side by side
    G.history = Array.isArray(sv.history) ? sv.history : [];
    G.line = Array.isArray(sv.line) ? sv.line : G.history.slice();
  }
  G.undos = sv.undos || 0;
  G.daily = sv.daily && typeof sv.daily.day === 'string' && DIFF[sv.daily.diff] ? { day: sv.daily.day, diff: sv.daily.diff } : null;
  G.hintsLeft = sv.hintsLeft === -1 ? Infinity : sv.hintsLeft;
  G.maxChain = sv.maxChain || 0;
  G.medals = new Set(Array.isArray(sv.medals) ? sv.medals : []);
  G.bestRun = sv.bestRun || 0;
  const { done, total } = progressOf();
  G.halfwaySaid = !!sv.halfwaySaid || done >= total / 2;
  G.almostSaid = !!sv.almostSaid || done >= Math.ceil(total * 0.85);
  // a save made mid-deal may have face-down tableau tops
  revealOpening();
  board.classList.remove('empty');
  cards.forEach((c) => { c.x = null; c._rx = null; c._ry = null; c._rz = null; c._rup = null; });
  syncComboHud(false);
  layout({ instant: true }); updateHUD(); maybeAutoFinish();
  PopupFX?.pill('✿', `DEAL #${G.seed} RESUMED`, `${DIFF[G.difficulty].label.toUpperCase()} · ${modeText().toUpperCase()}`, 'emerald');
  Companion.react('welcome');
  scheduleCheck();
  scheduleAutoStep(AUTO_STEP_MS);
}
function validSave(sv) {
  if (!sv || sv.v !== 1 || !DIFF[sv.difficulty] || !Array.isArray(sv.deck) || !sv.state) return false;
  const variant = sv.variant || 'klondike';
  if (!VARIANTS[variant] || sv.deck.length !== VARIANTS[variant].deck) return false;
  if (variant === 'klondike') return sv.draw === 1 || sv.draw === 3;
  if (variant === 'spider') return [1, 2, 4].includes(sv.suits);
  return true;
}
