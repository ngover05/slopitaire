/* Slopitaire — background check after each move for a game that can no longer be won. */
'use strict';

let stateVer = 0, checkT = null;

// the position in the variant solver's format
function variantState() {
  const ids = (p) => p.map((c) => c.id);
  switch (G.variant) {
    case 'spider': return {
      t: G.tab.map(ids), dn: G.tab.map((p) => { const k = p.findIndex((c) => c.up); return k < 0 ? p.length : k; }),
      s: ids(G.stock), f: G.found.filter((p) => p.length).length,
    };
    case 'freecell': {
      const f = [0, 0, 0, 0];
      G.found.forEach((p) => { if (p.length) f[p[0].suit] = p.length; });
      return { t: G.tab.map(ids), c: G.cells.map((p) => (p.length ? p[0].id : -1)), f };
    }
    case 'pyramid': return { p: G.pyr.map((p) => (p.length ? p[0].id : -1)), s: ids(G.stock), w: ids(G.waste), pass: G.passes };
    case 'tripeaks': return { p: G.pyr.map((p) => (p.length ? p[0].id : -1)), s: ids(G.stock), w: ids(G.waste) };
    default: return null;
  }
}
const variantOpt = () => ({ suits: G.suits, maxPasses: passLimit() });

// Background loss checks run after every move. A Spider or FreeCell proof only ever finishes near the end of a
// game (the space is too big earlier), so they get a shorter time budget instead of burning seconds of CPU per
// move. Spider's typed-array search runs ~400k positions/s, so its node cap sits near what 1.2 s allows. FreeCell's
// runs ~1.2M positions/s, so 800k positions takes about 0.7 s. Pyramid's packed-key search runs ~3M positions/s;
// 4M positions takes about 1.3 s and caps its visited table at 64 MB.
const ANALYZE_BUDGET = {
  spider: { limit: 400000, ms: 1200 }, freecell: { limit: 800000, ms: 2000 },
  pyramid: { limit: 4000000, ms: 3000 }, tripeaks: { limit: 250000, ms: 3000 },
};
function solverState() {
  const ids = (p) => p.map((c) => c.id);
  const f = [0, 0, 0, 0];
  G.found.forEach((p) => { if (p.length) f[p[0].suit] = p.length; });
  return {
    t: G.tab.map(ids),
    dn: G.tab.map((p) => { const k = p.findIndex((c) => c.up); return k < 0 ? p.length : k; }),
    f, s: ids(G.stock), w: ids(G.waste), p: G.passes,
  };
}
function scheduleCheck() {
  const ver = ++stateVer;
  clearTimeout(checkT);
  const mode = settings.detectLoss;
  if (mode === 'off' || !G || G.won || G.lost || !G.started) { Analyzer.stop('analyze'); return; }
  checkT = setTimeout(() => runCheck(ver), 350);
}
// A check that cannot run now (deal / auto-finish animation, or the worker busy with a hint plan or deal search)
// or that gets cancelled by another job is retried for the same position. Without the retry a deadlock reached on
// the last possible move was never re-checked, because no further move comes along to schedule another check.
function retryCheck(ver, ms) {
  if (ver !== stateVer) return;
  clearTimeout(checkT);
  checkT = setTimeout(() => runCheck(ver), ms);
}
function runCheck(ver) {
  const mode = settings.detectLoss;
  if (ver !== stateVer || !G || G.won || G.lost || mode === 'off') return;
  if (busy || Analyzer.isBusy()) { retryCheck(ver, 600); return; }
  const job = G.variant === 'klondike'
    ? { id: ver, mode, state: solverState(), draw: G.draw, maxPasses: passLimit(), limit: 250000, ms: 4000 }
    : { id: ver, mode, variant: G.variant, state: variantState(), opt: variantOpt(), ...ANALYZE_BUDGET[G.variant] };
  // on phones a multi-second search after every move heats the CPU and slows everything else down
  if (perfLite()) { job.limit = Math.round(job.limit * 0.4); job.ms = Math.min(job.ms, 1500); }
  Analyzer.run(job, (r) => {
    if (ver !== stateVer || !G || G.won || G.lost || settings.detectLoss !== mode) return;
    if (!r || r.id !== ver || busy) { retryCheck(ver, 1000); return; }
    G.analysis = r.result;
    if ((mode === 'solver' && r.result === 'lose') || (mode === 'stuck' && r.result === 'stuck')) declareLost(mode);
  });
}
