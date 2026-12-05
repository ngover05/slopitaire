/* Slopitaire — solvers for the Spider, FreeCell, Pyramid and TriPeaks variants.
 *  - deal():     the opening layout of a shuffled deck (the game deals from this too, so both always agree)
 *  - rate():     solve a fresh deal within a node budget, used to hand out verified-winnable deals
 *  - analyze():  exhaustive search from a mid-game position: 'win' | 'lose' | 'unknown'
 *  - progress(): can any useful move still be reached? 'progress' | 'stuck' | 'unknown'
 *  - plan():     the move list the ◈ Auto autopilot plays (a full win, or the best partial line it found)
 * Cards are ints. A 52-card deck uses suit = id/13|0 (0♥ 1♦ 2♣ 3♠), rank = id%13 + 1. Spider's 104 cards map
 * onto 1, 2 or 4 suits with spiderSuit(). Deck order: the last element is the top of the deck.
 * Self-contained so the game can also run it inside its Web Worker (via toString()).
 */
function variantSolverFactory() {
  'use strict';
  const now = Date.now;

  // ------------------------------------------------------------ cards
  const rankOf = (id) => (id % 13) + 1;
  const suitOf = (id) => (id / 13) | 0;
  // Spider: 8 runs of 13. 1 suit = all spades, 2 suits = spades & hearts, 4 suits = two of each.
  function spiderSuit(id, suits) {
    const g = (id / 13) | 0;
    return suits === 1 ? 3 : suits === 2 ? (g % 2 ? 0 : 3) : g % 4;
  }
  const redSuit = (s) => s < 2;

  // ------------------------------------------------------------ shared layouts
  // Pyramid: 7 rows, row r holds r+1 cards at index r(r+1)/2 + j. Card (r, j) is covered by (r+1, j) and (r+1, j+1).
  const PYR_COVER = [], PYR_ROW = [];
  for (let r = 0; r < 7; r++) {
    for (let j = 0; j <= r; j++) {
      PYR_ROW.push(r);
      const base = ((r + 1) * (r + 2)) / 2;
      PYR_COVER.push(r < 6 ? [base + j, base + j + 1] : []);
    }
  }
  // TriPeaks: rows of 3, 6, 9 and 10 (indices 0-2, 3-8, 9-17, 18-27): three peaks sharing a 10-card base.
  const TP_COVER = [], TP_ROW = [];
  for (let p = 0; p < 3; p++) { TP_COVER.push([3 + 2 * p, 4 + 2 * p]); TP_ROW.push(0); }
  for (let j = 0; j < 6; j++) { const k = 3 * (j >> 1) + (j & 1); TP_COVER.push([9 + k, 10 + k]); TP_ROW.push(1); }
  for (let k = 0; k < 9; k++) { TP_COVER.push([18 + k, 19 + k]); TP_ROW.push(2); }
  for (let k = 0; k < 10; k++) { TP_COVER.push([]); TP_ROW.push(3); }

  function deal(variant, deck) {
    const d = deck.slice();
    if (variant === 'spider') {
      const t = Array.from({ length: 10 }, () => []);
      for (let r = 0; r < 6; r++) for (let c = 0; c < 10; c++) if (r < (c < 4 ? 6 : 5)) t[c].push(d.pop());
      return { t, dn: t.map((p) => p.length - 1), s: d, f: 0 };
    }
    if (variant === 'freecell') {
      const t = Array.from({ length: 8 }, () => []);
      for (let k = 0; k < 52; k++) t[k % 8].push(d.pop());
      return { t, c: [-1, -1, -1, -1], f: [0, 0, 0, 0] };
    }
    if (variant === 'pyramid') {
      const p = [];
      for (let k = 0; k < 28; k++) p.push(d.pop());
      return { p, s: d, w: [], pass: 1 };
    }
    if (variant === 'tripeaks') {
      const p = [];
      for (let k = 0; k < 28; k++) p.push(d.pop());
      const w = [d.pop()];
      return { p, s: d, w };
    }
    return null;
  }

  // ------------------------------------------------------------ binary max-heap of node indices by score
  function makeHeap() {
    const ids = [], pri = [];
    function up(i) {
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (pri[p] >= pri[i]) break;
        [ids[p], ids[i]] = [ids[i], ids[p]]; [pri[p], pri[i]] = [pri[i], pri[p]];
        i = p;
      }
    }
    function down(i) {
      const n = ids.length;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < n && pri[l] > pri[m]) m = l;
        if (r < n && pri[r] > pri[m]) m = r;
        if (m === i) break;
        [ids[m], ids[i]] = [ids[i], ids[m]]; [pri[m], pri[i]] = [pri[i], pri[m]];
        i = m;
      }
    }
    return {
      get size() { return ids.length; },
      push(id, p) { ids.push(id); pri.push(p); up(ids.length - 1); },
      pop() {
        const top = ids[0], last = ids.pop(), lp = pri.pop();
        if (ids.length) { ids[0] = last; pri[0] = lp; down(0); }
        return top;
      },
    };
  }

  // ------------------------------------------------------------ FreeCell
  // state: { t: 8 columns of ids (last = top), c: 4 cells (id or -1), f: foundation height per suit }
  // suitless (rate() only): tableau and cell cards are keyed by rank and colour, so two positions that differ only by
  // swapping same-colour suits count as one. That can wrongly reject a winnable deal, but any win it finds is real.
  const FC_SYM = (c) => rankOf(c) * 2 + (redSuit(suitOf(c)) ? 0 : 1);
  const FC = {
    suitless: false,
    init(st, opt) {
      FC.suitless = !!(opt && opt.suitless);
      return { t: st.t.map((p) => p.slice()), c: st.c.slice(), f: st.f.slice() };
    },
    clone(s) { return { t: s.t.map((p) => p.slice()), c: s.c.slice(), f: s.f.slice() }; },
    key(s) {
      const sym = FC.suitless ? FC_SYM : (c) => c;
      const cols = s.t.map((p) => String.fromCharCode(...p.map((c) => sym(c) + 48))).sort();
      const cells = s.c.filter((c) => c >= 0).map(sym).sort((a, b) => a - b).join(',');
      return s.f.join(',') + '|' + cells + '|' + cols.join('|');
    },
    won(s) { return s.f[0] + s.f[1] + s.f[2] + s.f[3] === 52; },
    fits(lo, hi) { return rankOf(hi) === rankOf(lo) + 1 && redSuit(suitOf(hi)) !== redSuit(suitOf(lo)); },
    cap(free, empty) { return (free + 1) * (1 << empty); },
    // Blake & Gent's safe-autoplay rule for games that never take a card back off the foundation: a card of rank r
    // goes home at once if both opposite-colour foundations hold r-1, or they hold r-2 and its partner suit (same
    // colour) holds r-3.
    safe(s, c) {
      const r = rankOf(c);
      if (r <= 2) return true;
      const su = suitOf(c), red = redSuit(su);
      let opp = 13;
      for (let x = 0; x < 4; x++) if (redSuit(x) !== red && s.f[x] < opp) opp = s.f[x];
      return opp >= r - 1 || (opp >= r - 2 && s.f[su ^ 1] >= r - 3);
    },
    homeable(s, c) { return s.f[suitOf(c)] === rankOf(c) - 1; },
    // moves sending a card to the foundation are listed first; the rest are tableau / cell shuffles
    moves(s) {
      const out = [];
      let free = 0, firstFree = -1, empty = 0, firstEmpty = -1;
      for (let k = 0; k < 4; k++) if (s.c[k] < 0) { free++; if (firstFree < 0) firstFree = k; }
      for (let i = 0; i < 8; i++) if (!s.t[i].length) { empty++; if (firstEmpty < 0) firstEmpty = i; }
      for (let i = 0; i < 8; i++) {
        const p = s.t[i];
        if (p.length && FC.homeable(s, p[p.length - 1])) out.push(['tf', i]);
      }
      for (let k = 0; k < 4; k++) if (s.c[k] >= 0 && FC.homeable(s, s.c[k])) out.push(['cf', k]);
      for (let i = 0; i < 8; i++) {
        const p = s.t[i], n = p.length;
        if (!n) continue;
        let run = 1;
        while (run < n && FC.fits(p[n - run], p[n - run - 1])) run++;
        for (let j = 0; j < 8; j++) {
          if (j === i) continue;
          const q = s.t[j];
          if (q.length) {
            const need = rankOf(q[q.length - 1]) - rankOf(p[n - 1]);
            if (need >= 1 && need <= run && need <= FC.cap(free, empty) && FC.fits(p[n - need], q[q.length - 1])) out.push(['tt', i, need, j]);
          } else if (j === firstEmpty) {
            const most = Math.min(run, FC.cap(free, empty - 1));
            for (let m = most; m >= 1; m--) if (m < n) out.push(['tt', i, m, j]);
          }
        }
      }
      for (let k = 0; k < 4; k++) {
        const c = s.c[k];
        if (c < 0) continue;
        for (let j = 0; j < 8; j++) {
          const q = s.t[j];
          if (q.length ? FC.fits(c, q[q.length - 1]) : j === firstEmpty) out.push(['ct', k, j]);
        }
      }
      if (firstFree >= 0) for (let i = 0; i < 8; i++) if (s.t[i].length) out.push(['tc', i, firstFree]);
      return out;
    },
    applyOne(s, m) {
      switch (m[0]) {
        case 'tf': { const c = s.t[m[1]].pop(); s.f[suitOf(c)]++; break; }
        case 'cf': { const c = s.c[m[1]]; s.c[m[1]] = -1; s.f[suitOf(c)]++; break; }
        case 'tt': { const mov = s.t[m[1]].splice(s.t[m[1]].length - m[2]); s.t[m[3]].push(...mov); break; }
        case 'ct': { s.t[m[2]].push(s.c[m[1]]); s.c[m[1]] = -1; break; }
        case 'tc': { s.c[m[2]] = s.t[m[1]].pop(); break; }
        default: break;
      }
    },
    // applies m, then every provably safe trip home (recorded so the autopilot replays them too)
    apply(s, m) {
      const n = FC.clone(s), seq = [m];
      FC.applyOne(n, m);
      for (let again = true; again;) {
        again = false;
        for (let i = 0; i < 8; i++) {
          const p = n.t[i];
          if (p.length && FC.homeable(n, p[p.length - 1]) && FC.safe(n, p[p.length - 1])) { const mm = ['tf', i]; FC.applyOne(n, mm); seq.push(mm); again = true; }
        }
        for (let k = 0; k < 4; k++) {
          if (n.c[k] >= 0 && FC.homeable(n, n.c[k]) && FC.safe(n, n.c[k])) { const mm = ['cf', k]; FC.applyOne(n, mm); seq.push(mm); again = true; }
        }
      }
      return { s: n, seq, prog: seq.some((x) => x[0] === 'tf' || x[0] === 'cf') };
    },
    score(s) {
      let home = s.f[0] + s.f[1] + s.f[2] + s.f[3], blocked = 0, free = 0, empty = 0;
      for (let k = 0; k < 4; k++) if (s.c[k] < 0) free++;
      for (const p of s.t) {
        if (!p.length) { empty++; continue; }
        let lo = 99;
        for (let k = 0; k < p.length; k++) {
          const r = rankOf(p[k]);
          if (r > lo) blocked++;
          else lo = r;
        }
      }
      return home * 6 - blocked * 3 + free * 2 + empty * 4;
    },
  };

  // ------------------------------------------------------------ Spider
  // state: { t: 10 columns (last = top), dn: face-down count per column, s: stock (last = next dealt), f: runs done }
  const SP = {
    suits: 4, full: false,
    init(st, opt) {
      SP.suits = opt.suits || 4;
      SP.full = !!opt.exhaustive;
      return { t: st.t.map((p) => p.slice()), dn: st.dn.slice(), s: st.s.slice(), f: st.f | 0 };
    },
    clone(s) { return { t: s.t.map((p) => p.slice()), dn: s.dn.slice(), s: s.s.slice(), f: s.f }; },
    // runs differing only by which physical copy of a card is where are the same position
    sym(c) { return SP.suits === 4 ? (c % 52) : SP.suits === 2 ? (c % 26) : (c % 13); },
    key(s) {
      return s.s.length + '|' + s.t.map((p, i) => s.dn[i] + ':' + String.fromCharCode(...p.map((c) => SP.sym(c) + 48))).join('|');
    },
    won(s) { return s.f >= 8; },
    suit(c) { return spiderSuit(c, SP.suits); },
    runLen(s, i) {
      const p = s.t[i], n = p.length;
      if (!n || s.dn[i] >= n) return 0;
      let run = 1;
      while (run < n - s.dn[i]) {
        const a = p[n - run], b = p[n - run - 1];
        if (rankOf(b) !== rankOf(a) + 1 || SP.suit(a) !== SP.suit(b)) break;
        run++;
      }
      return run;
    },
    moves(s) {
      const out = [];
      let empty = 0;
      for (let i = 0; i < 10; i++) if (!s.t[i].length) empty++;
      let firstEmpty = -1;
      for (let i = 0; i < 10; i++) if (!s.t[i].length) { firstEmpty = i; break; }
      for (let i = 0; i < 10; i++) {
        const p = s.t[i], n = p.length;
        const run = SP.runLen(s, i);
        if (!run) continue;
        for (let j = 0; j < 10; j++) {
          if (j === i) continue;
          const q = s.t[j];
          if (q.length) {
            const top = q[q.length - 1];
            const need = rankOf(top) - rankOf(p[n - 1]);
            if (need < 1 || need > run) continue;
            const base = p[n - need];
            // moving off a card that already continues the run only helps if the new spot is same-suit and the old one was not
            if (n - need - 1 >= s.dn[i] && n - need - 1 >= 0) {
              const under = p[n - need - 1];
              if (!SP.full && rankOf(under) === rankOf(base) + 1 && !(SP.suit(top) === SP.suit(base) && SP.suit(under) !== SP.suit(base))) continue;
            }
            out.push(['tt', i, need, j]);
          } else if (j === firstEmpty) {
            for (let m = run; m >= 1; m--) {
              if (m === n) continue;            // the whole column into an empty one changes nothing
              const under = p[n - m - 1];
              if (!SP.full && n - m - 1 >= s.dn[i] && rankOf(under) === rankOf(p[n - m]) + 1 && SP.suit(under) === SP.suit(p[n - m])) continue;
              out.push(['tt', i, m, j]);
            }
          }
        }
      }
      if (s.s.length && !empty) out.push(['deal']);
      return out;
    },
    settle(s, i, info) {
      const p = s.t[i];
      if (p.length >= 13 && s.dn[i] <= p.length - 13 && SP.runLen(s, i) >= 13 && rankOf(p[p.length - 13]) === 13) {
        p.splice(p.length - 13);
        s.f++;
        info.run = true;
      }
      if (p.length && s.dn[i] >= p.length) { s.dn[i] = p.length - 1; info.flip = true; }
    },
    apply(s, m) {
      const n = SP.clone(s), info = { run: false, flip: false };
      if (m[0] === 'deal') {
        for (let i = 0; i < 10; i++) n.t[i].push(n.s.pop());
        for (let i = 0; i < 10; i++) SP.settle(n, i, info);
        return { s: n, seq: [m], prog: true };
      }
      const mov = n.t[m[1]].splice(n.t[m[1]].length - m[2]);
      n.t[m[3]].push(...mov);
      if (n.dn[m[1]] > n.t[m[1]].length) n.dn[m[1]] = n.t[m[1]].length;
      SP.settle(n, m[1], info);
      SP.settle(n, m[3], info);
      return { s: n, seq: [m], prog: info.run || info.flip };
    },
    score(s) {
      let down = 0, links = 0, loose = 0, empty = 0;
      for (let i = 0; i < 10; i++) {
        const p = s.t[i];
        down += s.dn[i];
        if (!p.length) { empty++; continue; }
        for (let k = Math.max(1, s.dn[i] + 1); k < p.length; k++) {
          if (rankOf(p[k - 1]) === rankOf(p[k]) + 1) { if (SP.suit(p[k - 1]) === SP.suit(p[k])) links += 3; else links += 1; } else loose++;
        }
      }
      return s.f * 120 - down * 9 + links * 2 - loose * 2 + empty * 8 - s.s.length * 0.35;
    },
  };

  // ------------------------------------------------------------ Pyramid
  // The talon is kept in draw order: waste cards first, then the stock from its top down. Removing a talon card only
  // ever happens to the waste top, so state = pyramid cards left, talon cards removed, how many are drawn, pass count.
  // Moves (Blake & Gent):
  //  - An exposed king, in the pyramid or on top of the waste, is removed at once as the only move. A king never
  //    pairs, so taking it away can't block anything.
  //  - K+ talon moves (Bjarnason et al.), in the exhaustive searches (analyze / progress) only: there is no plain draw
  //    or redeal step. Instead, any talon card that some run of draws reaches can be removed (a king) or paired with
  //    an exposed pyramid card in one move. It is reached without a redeal when it can be (the waste top, or a stock
  //    card), else through one redeal. apply() expands the move back into the game's ['d'] draw and ['r'] redeal
  //    steps, then ['k', -1] / ['p', a, -1] on the waste top. The best-first search (rate / plan) keeps plain draws:
  //    with K+ every child scores the same, and it searched twice as long per deal.
  // Internal moves: ['k', i] / ['p', i, j] for pyramid cards, ['K', k] / ['P', i, k] for talon card k, ['d'], ['r'].
  const PY = {
    maxPasses: Infinity, kplus: true,
    init(st, opt) {
      PY.maxPasses = opt.maxPasses == null ? Infinity : opt.maxPasses;
      PY.kplus = !!opt.exhaustive;
      const talon = st.w.concat(st.s.slice().reverse());
      let mask = 0;
      for (let i = 0; i < 28; i++) if (st.p[i] >= 0) mask |= (1 << i);
      PY.cards = st.p.slice();
      PY.talon = talon;
      return { m: mask >>> 0, r: 0, ptr: st.w.length, pass: st.pass || 1 };
    },
    key(s) { return s.m + ':' + s.r + ':' + s.ptr + (PY.maxPasses === Infinity ? '' : ':' + s.pass); },
    won(s) { return s.m === 0; },
    exposed(s, i) {
      if (!((s.m >>> i) & 1)) return false;
      const cv = PYR_COVER[i];
      return !cv.length || (!((s.m >>> cv[0]) & 1) && !((s.m >>> cv[1]) & 1));
    },
    wasteTop(s) { for (let k = s.ptr - 1; k >= 0; k--) if (!((s.r >>> k) & 1)) return k; return -1; },
    // talon cards some run of draws reaches: the waste top, then the stock in draw order, then (if a redeal is left)
    // the rest of the waste in draw order
    reach(s) {
      const out = [], wt = PY.wasteTop(s), n = PY.talon.length;
      if (wt >= 0) out.push(wt);
      for (let k = s.ptr; k < n; k++) if (!((s.r >>> k) & 1)) out.push(k);
      if (s.pass < PY.maxPasses) for (let k = 0; k < wt; k++) if (!((s.r >>> k) & 1)) out.push(k);
      return out;
    },
    moves(s) {
      const out = [], ex = [];
      for (let i = 27; i >= 0; i--) if (PY.exposed(s, i)) ex.push(i);
      for (const i of ex) if (rankOf(PY.cards[i]) === 13) return [['k', i]];
      const wt = PY.wasteTop(s);
      if (wt >= 0 && rankOf(PY.talon[wt]) === 13) return [['K', wt]];
      for (let a = 0; a < ex.length; a++) {
        const ra = rankOf(PY.cards[ex[a]]);
        for (let b = a + 1; b < ex.length; b++) if (ra + rankOf(PY.cards[ex[b]]) === 13) out.push(['p', ex[a], ex[b]]);
      }
      if (!PY.kplus) {
        // plain talon moves: pair with the waste top, then draw or redeal
        if (wt >= 0) { const rw = rankOf(PY.talon[wt]); for (const i of ex) if (rankOf(PY.cards[i]) + rw === 13) out.push(['P', i, wt]); }
        if (~s.r & (2 ** PY.talon.length - 1) & ~((1 << s.ptr) - 1)) out.push(['d']);
        else if (wt >= 0 && s.pass < PY.maxPasses) out.push(['r']);
        return out;
      }
      for (const k of PY.reach(s)) {
        const rk = rankOf(PY.talon[k]);
        if (rk === 13) { out.push(['K', k]); continue; }
        for (let a = 0; a < ex.length; a++) if (rankOf(PY.cards[ex[a]]) + rk === 13) out.push(['P', ex[a], k]);
      }
      return out;
    },
    apply(s, m) {
      const n = { m: s.m, r: s.r, ptr: s.ptr, pass: s.pass }, seq = [];
      const kind = m[0];
      if (kind === 'd') {
        while ((n.r >>> n.ptr) & 1) n.ptr++;
        n.ptr++;
        return { s: n, seq: [m], prog: false };
      }
      if (kind === 'r') { n.ptr = 0; n.pass++; return { s: n, seq: [m], prog: false }; }
      if (kind === 'k') { n.m = (n.m & ~(1 << m[1])) >>> 0; seq.push(m); }
      else if (kind === 'p') { n.m = (n.m & ~(1 << m[1]) & ~(1 << m[2])) >>> 0; seq.push(m); }
      else {
        // bring talon card k to the waste top with the game's own draw / redeal steps, then remove it
        const k = kind === 'K' ? m[1] : m[2], wt = PY.wasteTop(s);
        const draws = (from, to) => { for (let x = from; x < to; x++) if (!((n.r >>> x) & 1)) seq.push(['d']); };
        if (k !== wt) {
          if (k < n.ptr) { draws(n.ptr, PY.talon.length); seq.push(['r']); n.pass++; draws(0, k + 1); }
          else draws(n.ptr, k + 1);
          n.ptr = k + 1;
        }
        n.r = (n.r | (1 << k)) >>> 0;
        if (kind === 'K') seq.push(['k', -1]);
        else { n.m = (n.m & ~(1 << m[1])) >>> 0; seq.push(['p', m[1], -1]); }
      }
      return { s: n, seq, prog: true };
    },
    score(s) {
      let left = 0;
      for (let i = 0; i < 28; i++) if ((s.m >>> i) & 1) left += 1 + (6 - PYR_ROW[i]) * 0.15;
      return -left * 10 - s.pass * 2;
    },
  };

  // ------------------------------------------------------------ TriPeaks
  // state: m = peak cards left (bitmask), k = stock cards left, top = waste top card
  const TP = {
    init(st) {
      let mask = 0;
      for (let i = 0; i < 28; i++) if (st.p[i] >= 0) mask |= (1 << i);
      TP.cards = st.p.slice();
      TP.stock = st.s.slice();
      return { m: mask >>> 0, k: st.s.length, top: st.w.length ? st.w[st.w.length - 1] : -1 };
    },
    key(s) { return s.m + ':' + s.k + ':' + (s.top < 0 ? -1 : rankOf(s.top)); },
    won(s) { return s.m === 0; },
    exposed(s, i) {
      if (!((s.m >>> i) & 1)) return false;
      const cv = TP_COVER[i];
      return !cv.length || (!((s.m >>> cv[0]) & 1) && !((s.m >>> cv[1]) & 1));
    },
    adj(a, b) { const d = Math.abs(rankOf(a) - rankOf(b)); return d === 1 || d === 12; },
    moves(s) {
      const out = [];
      if (s.top >= 0) {
        for (let i = 0; i < 28; i++) if (TP.exposed(s, i) && TP.adj(TP.cards[i], s.top)) out.push(['t', i]);
      }
      // uncover-first: plays from higher rows reach the peaks
      out.sort((a, b) => TP_ROW[a[1]] - TP_ROW[b[1]]);
      if (s.k > 0) out.push(['d']);
      return out;
    },
    apply(s, m) {
      if (m[0] === 'd') return { s: { m: s.m, k: s.k - 1, top: TP.stock[s.k - 1] }, seq: [m], prog: true };
      return { s: { m: (s.m & ~(1 << m[1])) >>> 0, k: s.k, top: TP.cards[m[1]] }, seq: [m], prog: true };
    },
    score(s) {
      let left = 0;
      for (let i = 0; i < 28; i++) if ((s.m >>> i) & 1) left += 1 + (3 - TP_ROW[i]) * 0.2;
      return -left * 10 + s.k * 0.6;
    },
  };

  const ENGINES = { freecell: FC, spider: SP, pyramid: PY, tripeaks: TP };

  // Position keys can run past 150 characters (Spider); visited sets store a 64-bit hash of them instead (two
  // independent 32-bit mixes), which cuts their memory several times over at a negligible collision risk.
  function hkey(str) {
    let a = 0x811c9dc5, b = 0x9747b28c;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 13;
    }
    return (a >>> 0).toString(36) + ':' + (b >>> 0).toString(36);
  }

  // Lazy depth-first search for the exhaustive checks (analyze / progress). Only the current line of play is held
  // in memory (one frame per depth, moves generated on entry), plus the hashed visited set.
  function dfs(variant, st, opt) {
    if (variant === 'spider' && st) return spiderDfs(st, opt);
    if (variant === 'pyramid' && st) { const r = PYX.run(st, opt); if (r) return r; }
    if (variant === 'freecell' && st) { const r = FCX.run(st, opt); if (r) return r; }
    const E = ENGINES[variant];
    if (!E || !st) return { result: 'unknown', nodes: 0 };
    const limit = opt.limit || 250000, ms = opt.ms || 4000, goal = opt.goal || 'win';
    const t0 = now();
    const root = E.init(st, opt);
    if (goal === 'win' && E.won(root)) return { result: 'win', nodes: 0 };
    const seen = new Set([hkey(E.key(root))]);
    const stack = [{ s: root, moves: E.moves(root), i: 0 }];
    let nodes = 0, steps = 0;
    while (stack.length) {
      if (nodes >= limit || ((++steps & 255) === 0 && now() - t0 > ms)) return { result: 'unknown', nodes };
      const f = stack[stack.length - 1];
      if (f.i >= f.moves.length) { stack.pop(); continue; }
      const r = E.apply(f.s, f.moves[f.i++]);
      if (goal === 'progress' && r.prog) return { result: 'win', nodes };
      const k = hkey(E.key(r.s));
      if (seen.has(k)) continue;
      seen.add(k);
      nodes++;
      if (goal === 'win' && E.won(r.s)) return { result: 'win', nodes };
      stack.push({ s: r.s, moves: E.moves(r.s), i: 0 });
    }
    return { result: 'lose', nodes };
  }

  // ------------------------------------------------------------ Spider exhaustive search
  // The same search as dfs() over the SP engine in exhaustive mode (same moves, same 'win' / 'progress' goals),
  // tuned for the loss checks that run after every move: the position lives in typed arrays and every move is
  // applied and undone in place, so nothing is allocated per position; positions are keyed by a 64-bit hash
  // (two 32-bit halves) rebuilt from per-column hashes, and stored in an open-addressing table. Once the stock
  // is empty no card is ever dealt onto a specific column again, so columns that are just reordered count as one
  // position (column order still matters while the stock lasts, since each deal hands column k a known card).
  const SPX = (() => {
    const CS = 128;                                   // column stride (104 cards max)
    const SNAP = 56;                                  // per-depth undo record, see apply()
    const col = new Uint8Array(10 * CS), len = new Int32Array(10), dn = new Int32Array(10);
    const colH1 = new Int32Array(10), colH2 = new Int32Array(10);
    const RANK = new Uint8Array(104), SUIT = new Uint8Array(104), SYM = new Uint8Array(104);
    const SALT1 = new Int32Array(10), SALT2 = new Int32Array(10);
    for (let i = 0; i < 10; i++) {
      SALT1[i] = Math.imul(i + 1, 0x9e3779b1);
      SALT2[i] = Math.imul(i + 7, 0x85ebca6b);
    }
    const runStack = new Uint8Array(13 * 16);
    let stock = new Uint8Array(104), slen = 0, f = 0, rp = 0;
    let snap = new Int32Array(SNAP * 1024), moveBuf = new Int32Array(8192);
    let fStart = new Int32Array(1024), fEnd = new Int32Array(1024), fCur = new Int32Array(1024);
    let seenKeys = new Int32Array(1 << 17), seenMask = (1 << 16) - 1, seenSize = 0;
    let h1 = 0, h2 = 0;
    const imul = Math.imul;

    function setSuits(suits) {
      for (let c = 0; c < 104; c++) {
        RANK[c] = (c % 13) + 1;
        SUIT[c] = spiderSuit(c, suits);
        SYM[c] = suits === 4 ? (c % 52) : suits === 2 ? (c % 26) : (c % 13);
      }
    }
    function colHash(i) {
      let a = imul(dn[i] + 1, 0x27d4eb2f) ^ 0x243f6a88, b = imul(dn[i] + 3, 0x165667b1) ^ 0x13198a2e;
      const base = i * CS, n = len[i];
      for (let k = 0; k < n; k++) {
        const v = SYM[col[base + k]] + 1;
        a = imul(a ^ v, 0x85ebca6b); a ^= a >>> 13;
        b = imul(b + v, 0xc2b2ae35); b ^= b >>> 16;
      }
      a = imul(a ^ (a >>> 16), 0x7feb352d); a ^= a >>> 15;
      b = imul(b ^ (b >>> 15), 0x846ca68b); b ^= b >>> 16;
      colH1[i] = a; colH2[i] = b;
    }
    function posHash() {
      let a = imul(slen + 1, 0x9e3779b1), b = imul(slen + 5, 0xc2b2ae35);
      if (slen) {
        for (let i = 0; i < 10; i++) {
          let x = colH1[i] ^ SALT1[i], y = colH2[i] ^ SALT2[i];
          x = imul(x ^ (x >>> 16), 0x85ebca6b); y = imul(y ^ (y >>> 13), 0xc2b2ae35);
          a = (a + (x ^ (x >>> 15))) | 0; b = (b + (y ^ (y >>> 16))) | 0;
        }
      } else {
        for (let i = 0; i < 10; i++) { a = (a + colH1[i]) | 0; b = (b + colH2[i]) | 0; }
      }
      h1 = imul(a ^ (a >>> 16), 0x85ebca6b) ^ (b >>> 7);
      h2 = imul(b ^ (b >>> 15), 0x27d4eb2f) ^ (a >>> 11);
      if (!(h1 | h2)) h1 = 1;                         // 0,0 marks an empty slot
    }
    // true when the position was new (and is now recorded)
    function seenInsert() {
      if (seenSize * 3 >= (seenMask + 1) * 2) {
        const old = seenKeys, cap = (seenMask + 1) << 1;
        seenKeys = new Int32Array(cap * 2); seenMask = cap - 1;
        for (let s = 0; s < old.length; s += 2) {
          const a = old[s], b = old[s + 1];
          if (!(a | b)) continue;
          let k = a & seenMask;
          while (seenKeys[k * 2] | seenKeys[k * 2 + 1]) k = (k + 1) & seenMask;
          seenKeys[k * 2] = a; seenKeys[k * 2 + 1] = b;
        }
      }
      let k = h1 & seenMask;
      for (;;) {
        const a = seenKeys[k * 2], b = seenKeys[k * 2 + 1];
        if (!(a | b)) break;
        if (a === h1 && b === h2) return false;
        k = (k + 1) & seenMask;
      }
      seenKeys[k * 2] = h1; seenKeys[k * 2 + 1] = h2;
      seenSize++;
      return true;
    }
    function runLen(i) {
      const n = len[i], d = dn[i];
      if (!n || d >= n) return 0;
      const base = i * CS;
      let run = 1;
      while (run < n - d) {
        const a = col[base + n - run], b = col[base + n - run - 1];
        if (RANK[b] !== RANK[a] + 1 || SUIT[a] !== SUIT[b]) break;
        run++;
      }
      return run;
    }
    // SP.settle: lift a finished K..A run off column i, then turn up its new top card. Returns 1 on progress.
    function settle(i, sb) {
      let prog = 0;
      const n = len[i];
      if (n >= 13 && dn[i] <= n - 13 && RANK[col[i * CS + n - 13]] === 13 && runLen(i) >= 13) {
        const base = i * CS + n - 13;
        for (let k = 0; k < 13; k++) runStack[rp++] = col[base + k];
        len[i] = n - 13;
        snap[sb + 43 + snap[sb + 42]++] = i;
        f++;
        prog = 1;
      }
      if (len[i] && dn[i] >= len[i]) { dn[i] = len[i] - 1; prog = 1; }
      return prog;
    }
    // move encoding: -1 = deal a row from the stock; otherwise src | count << 4 | dst << 12
    function genMoves(start) {
      if (moveBuf.length < start + 1200) { const nb = new Int32Array(moveBuf.length * 2 + 1200); nb.set(moveBuf); moveBuf = nb; }
      let sp = start, firstEmpty = -1;
      for (let i = 0; i < 10; i++) if (!len[i]) { firstEmpty = i; break; }
      for (let i = 0; i < 10; i++) {
        const run = runLen(i);
        if (!run) continue;
        const n = len[i], topRank = RANK[col[i * CS + n - 1]];
        for (let j = 0; j < 10; j++) {
          if (j === i) continue;
          const q = len[j];
          if (q) {
            const need = RANK[col[j * CS + q - 1]] - topRank;
            if (need >= 1 && need <= run) moveBuf[sp++] = i | (need << 4) | (j << 12);
          } else if (j === firstEmpty) {
            for (let m = run; m >= 1; m--) if (m !== n) moveBuf[sp++] = i | (m << 4) | (j << 12);
          }
        }
      }
      if (slen && firstEmpty < 0) moveBuf[sp++] = -1;
      return sp;
    }
    // Applies mv, saving everything needed to undo it in undo slot d. Returns 1 when the move made progress.
    function apply(mv, d) {
      if ((d + 1) * SNAP > snap.length) { const nb = new Int32Array(snap.length * 2); nb.set(snap); snap = nb; }
      const sb = d * SNAP;
      for (let i = 0; i < 10; i++) {
        snap[sb + i] = len[i]; snap[sb + 10 + i] = dn[i];
        snap[sb + 20 + i] = colH1[i]; snap[sb + 30 + i] = colH2[i];
      }
      snap[sb + 40] = slen; snap[sb + 41] = f; snap[sb + 42] = 0; snap[sb + 53] = mv;
      if (mv < 0) {
        for (let i = 0; i < 10; i++) col[i * CS + len[i]++] = stock[--slen];
        for (let i = 0; i < 10; i++) { settle(i, sb); colHash(i); }
        return 1;
      }
      const i = mv & 15, m = (mv >> 4) & 255, j = mv >> 12;
      const src = i * CS + len[i] - m, dst = j * CS + len[j];
      for (let k = 0; k < m; k++) col[dst + k] = col[src + k];
      len[i] -= m; len[j] += m;
      if (dn[i] > len[i]) dn[i] = len[i];
      const prog = settle(i, sb) | settle(j, sb);
      colHash(i); colHash(j);
      return prog;
    }
    function undo(d) {
      const sb = d * SNAP, mv = snap[sb + 53];
      for (let r = snap[sb + 42] - 1; r >= 0; r--) {
        const c = snap[sb + 43 + r], base = c * CS + len[c];
        for (let k = 12; k >= 0; k--) col[base + k] = runStack[--rp];
        len[c] += 13;
      }
      if (mv >= 0) {
        const i = mv & 15, m = (mv >> 4) & 255, j = mv >> 12;
        const src = i * CS + snap[sb + i] - m, dst = j * CS + snap[sb + j];
        for (let k = 0; k < m; k++) col[src + k] = col[dst + k];
      }
      for (let i = 0; i < 10; i++) {
        len[i] = snap[sb + i]; dn[i] = snap[sb + 10 + i];
        colH1[i] = snap[sb + 20 + i]; colH2[i] = snap[sb + 30 + i];
      }
      slen = snap[sb + 40]; f = snap[sb + 41];
    }
    function load(st, suits) {
      setSuits(suits);
      for (let i = 0; i < 10; i++) {
        const p = st.t[i];
        len[i] = p.length; dn[i] = st.dn[i];
        for (let k = 0; k < p.length; k++) col[i * CS + k] = p[k];
        colHash(i);
      }
      if (stock.length < st.s.length) stock = new Uint8Array(st.s.length);
      slen = st.s.length;
      for (let k = 0; k < slen; k++) stock[k] = st.s[k];
      f = st.f | 0; rp = 0;
      if (seenKeys.length > (1 << 19)) { seenKeys = new Int32Array(1 << 17); seenMask = (1 << 16) - 1; }
      else seenKeys.fill(0);
      seenSize = 0;
    }
    function ensureFrames(d) {
      if (d < fStart.length) return;
      const grow = (a) => { const nb = new Int32Array(a.length * 2); nb.set(a); return nb; };
      fStart = grow(fStart); fEnd = grow(fEnd); fCur = grow(fCur);
    }

    function run(st, opt) {
      const limit = opt.limit || 250000, ms = opt.ms || 4000, goal = opt.goal || 'win';
      const t0 = now();
      load(st, opt.suits || 4);
      if (goal === 'win' && f >= 8) return { result: 'win', nodes: 0 };
      posHash(); seenInsert();
      let nodes = 0, steps = 0, top = 0;
      fStart[0] = 0; fEnd[0] = genMoves(0); fCur[0] = 0;
      for (;;) {
        if (nodes >= limit || ((++steps & 255) === 0 && now() - t0 > ms)) return { result: 'unknown', nodes };
        const cur = fCur[top];
        if (cur >= fEnd[top]) {
          if (!top) return { result: 'lose', nodes };
          top--;
          undo(top);
          continue;
        }
        fCur[top] = cur + 1;
        const prog = apply(moveBuf[cur], top);
        if (goal === 'progress' && prog) return { result: 'win', nodes };
        posHash();
        if (!seenInsert()) { undo(top); continue; }
        nodes++;
        if (goal === 'win' && f >= 8) return { result: 'win', nodes };
        top++;
        ensureFrames(top);
        fStart[top] = fEnd[top - 1];
        fEnd[top] = genMoves(fStart[top]);
        fCur[top] = fStart[top];
      }
    }
    return { run };
  })();
  function spiderDfs(st, opt) { return SPX.run(st, opt); }

  // ------------------------------------------------------------ FreeCell exhaustive search
  // The same search as dfs() over the FC engine (same moves in the same order, same safe autoplay, same 'win' /
  // 'progress' goals) without allocating per position: depth d's position lives in slot d of typed arrays (columns,
  // then lengths / cells / foundations, then per-column hashes), and a move writes its result into slot d + 1. The key
  // is a 64-bit hash (two 32-bit halves) that adds up per-column and per-cell hashes, so column and cell order don't
  // matter (FC.key sorts them). Foundations are left out: they hold exactly the cards that are nowhere else. Returns
  // null for a layout it cannot hold (dfs() then falls back to the generic search).
  const FCX = (() => {
    const imul = Math.imul;
    const CS = 32, CB = 8 * CS;                       // column stride; a column never grows past its start + 13
    const RANK = new Uint8Array(52), SUIT = new Uint8Array(52), RED = new Uint8Array(52);
    const CH1 = new Int32Array(52), CH2 = new Int32Array(52);
    for (let c = 0; c < 52; c++) {
      RANK[c] = rankOf(c); SUIT[c] = suitOf(c); RED[c] = redSuit(SUIT[c]) ? 1 : 0;
      let a = imul(c + 101, 0x9e3779b1), b = imul(c + 211, 0x85ebca6b);
      a ^= a >>> 15; a = imul(a, 0x2c1b3c6d); a ^= a >>> 12;
      b ^= b >>> 13; b = imul(b, 0x297a2d39); b ^= b >>> 15;
      CH1[c] = a; CH2[c] = b;
    }
    let col = new Uint8Array(CB * 128), meta = new Int8Array(16 * 128), hc = new Int32Array(16 * 128);
    let fEnd = new Int32Array(128), fCur = new Int32Array(128), moveBuf = new Int32Array(8192);
    let seenKeys = new Int32Array(1 << 17), seenMask = (1 << 16) - 1, seenSize = 0;
    let h1 = 0, h2 = 0;

    function ensureDepth(d) {
      if (d < fEnd.length) return;
      const grow = (a, k) => { const nb = new a.constructor(a.length * 2); nb.set(a); return nb; };
      col = grow(col); meta = grow(meta); hc = grow(hc); fEnd = grow(fEnd); fCur = grow(fCur);
    }
    // meta of slot d: [16d + i] column i's length, [16d + 8 + k] cell k (-1 = free), [16d + 12 + s] foundation height
    function colHash(d, i) {
      let a = 0x243f6a88, b = 0x13198a2e;
      const base = d * CB + i * CS, n = meta[d * 16 + i];
      for (let k = 0; k < n; k++) {
        const v = col[base + k] + 1;
        a = imul(a ^ v, 0x85ebca6b); a ^= a >>> 13;
        b = imul(b + v, 0xc2b2ae35); b ^= b >>> 16;
      }
      a = imul(a ^ (a >>> 16), 0x7feb352d); a ^= a >>> 15;
      b = imul(b ^ (b >>> 15), 0x846ca68b); b ^= b >>> 16;
      hc[d * 16 + i] = a; hc[d * 16 + 8 + i] = b;
    }
    function posHash(d) {
      let a = 0, b = 0;
      const hb = d * 16, mb = d * 16 + 8;
      for (let i = 0; i < 8; i++) { a = (a + hc[hb + i]) | 0; b = (b + hc[hb + 8 + i]) | 0; }
      for (let k = 0; k < 4; k++) { const c = meta[mb + k]; if (c >= 0) { a = (a + CH1[c]) | 0; b = (b + CH2[c]) | 0; } }
      h1 = imul(a ^ (a >>> 16), 0x85ebca6b) ^ (b >>> 7);
      h2 = imul(b ^ (b >>> 15), 0x27d4eb2f) ^ (a >>> 11);
      if (!(h1 | h2)) h1 = 1;                         // 0,0 marks an empty slot
    }
    // true when the position was new (and is now recorded)
    function seenInsert() {
      if (seenSize * 3 >= (seenMask + 1) * 2) {
        const old = seenKeys, cap = (seenMask + 1) << 1;
        seenKeys = new Int32Array(cap * 2); seenMask = cap - 1;
        for (let s = 0; s < old.length; s += 2) {
          const a = old[s], b = old[s + 1];
          if (!(a | b)) continue;
          let k = a & seenMask;
          while (seenKeys[k * 2] | seenKeys[k * 2 + 1]) k = (k + 1) & seenMask;
          seenKeys[k * 2] = a; seenKeys[k * 2 + 1] = b;
        }
      }
      let k = h1 & seenMask;
      for (;;) {
        const a = seenKeys[k * 2], b = seenKeys[k * 2 + 1];
        if (!(a | b)) break;
        if (a === h1 && b === h2) return false;
        k = (k + 1) & seenMask;
      }
      seenKeys[k * 2] = h1; seenKeys[k * 2 + 1] = h2;
      seenSize++;
      return true;
    }
    const fits = (lo, hi) => RANK[hi] === RANK[lo] + 1 && RED[hi] !== RED[lo];
    // FC.safe
    function safe(d, c) {
      const r = RANK[c];
      if (r <= 2) return true;
      const fb = d * 16 + 12, su = SUIT[c];
      const opp = su < 2 ? Math.min(meta[fb + 2], meta[fb + 3]) : Math.min(meta[fb], meta[fb + 1]);
      return opp >= r - 1 || (opp >= r - 2 && meta[fb + (su ^ 1)] >= r - 3);
    }
    // FC.moves, in the same order. Encoding: type | x << 3 | y << 8 | count << 13, with types
    // 0 tf (column x home), 1 cf (cell x home), 2 tt (count cards from column x to column y), 3 ct (cell x to column y),
    // 4 tc (column x to cell y)
    function genMoves(d, start) {
      if (moveBuf.length < start + 400) { const nb = new Int32Array(moveBuf.length * 2 + 400); nb.set(moveBuf); moveBuf = nb; }
      const mb = d * 16, cb = d * CB, fb = mb + 12;
      let out = start, free = 0, firstFree = -1, empty = 0, firstEmpty = -1;
      for (let k = 0; k < 4; k++) if (meta[mb + 8 + k] < 0) { free++; if (firstFree < 0) firstFree = k; }
      for (let i = 0; i < 8; i++) if (!meta[mb + i]) { empty++; if (firstEmpty < 0) firstEmpty = i; }
      for (let i = 0; i < 8; i++) {
        const n = meta[mb + i];
        if (n) { const c = col[cb + i * CS + n - 1]; if (meta[fb + SUIT[c]] === RANK[c] - 1) moveBuf[out++] = i << 3; }
      }
      for (let k = 0; k < 4; k++) {
        const c = meta[mb + 8 + k];
        if (c >= 0 && meta[fb + SUIT[c]] === RANK[c] - 1) moveBuf[out++] = 1 | (k << 3);
      }
      const cap = (free + 1) << empty, capE = empty ? (free + 1) << (empty - 1) : 0;
      for (let i = 0; i < 8; i++) {
        const n = meta[mb + i];
        if (!n) continue;
        const base = cb + i * CS, topC = col[base + n - 1];
        let run = 1;
        while (run < n && fits(col[base + n - run], col[base + n - run - 1])) run++;
        for (let j = 0; j < 8; j++) {
          if (j === i) continue;
          const q = meta[mb + j];
          if (q) {
            const dstTop = col[cb + j * CS + q - 1], need = RANK[dstTop] - RANK[topC];
            if (need >= 1 && need <= run && need <= cap && fits(col[base + n - need], dstTop)) moveBuf[out++] = 2 | (i << 3) | (j << 8) | (need << 13);
          } else if (j === firstEmpty) {
            const most = Math.min(run, capE);
            for (let m = most; m >= 1; m--) if (m < n) moveBuf[out++] = 2 | (i << 3) | (j << 8) | (m << 13);
          }
        }
      }
      for (let k = 0; k < 4; k++) {
        const c = meta[mb + 8 + k];
        if (c < 0) continue;
        for (let j = 0; j < 8; j++) {
          const q = meta[mb + j];
          if (q ? fits(c, col[cb + j * CS + q - 1]) : j === firstEmpty) moveBuf[out++] = 3 | (k << 3) | (j << 8);
        }
      }
      if (firstFree >= 0) for (let i = 0; i < 8; i++) if (meta[mb + i]) moveBuf[out++] = 4 | (i << 3) | (firstFree << 8);
      return out;
    }
    // FC.apply: writes the position after mv (played from slot d), plus every safe trip home, into slot d + 1.
    // Returns 1 when a card went home.
    function apply(mv, d) {
      const c = d + 1, mb = c * 16, cb = c * CB, fb = mb + 12;
      col.copyWithin(cb, d * CB, d * CB + CB);
      meta.copyWithin(mb, d * 16, d * 16 + 16);
      hc.copyWithin(c * 16, d * 16, d * 16 + 16);
      const type = mv & 7, x = (mv >> 3) & 31, y = (mv >> 8) & 31;
      let dirty = 0, prog = 0;
      if (type === 0) { const card = col[cb + x * CS + --meta[mb + x]]; meta[fb + SUIT[card]]++; dirty |= 1 << x; prog = 1; }
      else if (type === 1) { const card = meta[mb + 8 + x]; meta[mb + 8 + x] = -1; meta[fb + SUIT[card]]++; prog = 1; }
      else if (type === 2) {
        const cnt = mv >> 13, src = cb + x * CS + meta[mb + x] - cnt;
        col.copyWithin(cb + y * CS + meta[mb + y], src, src + cnt);
        meta[mb + x] -= cnt; meta[mb + y] += cnt;
        dirty |= (1 << x) | (1 << y);
      } else if (type === 3) { col[cb + y * CS + meta[mb + y]++] = meta[mb + 8 + x]; meta[mb + 8 + x] = -1; dirty |= 1 << y; }
      else { meta[mb + 8 + y] = col[cb + x * CS + --meta[mb + x]]; dirty |= 1 << x; }
      for (let again = true; again;) {
        again = false;
        for (let i = 0; i < 8; i++) {
          const n = meta[mb + i];
          if (!n) continue;
          const card = col[cb + i * CS + n - 1];
          if (meta[fb + SUIT[card]] === RANK[card] - 1 && safe(c, card)) {
            meta[mb + i] = n - 1; meta[fb + SUIT[card]]++; dirty |= 1 << i; prog = 1; again = true;
          }
        }
        for (let k = 0; k < 4; k++) {
          const card = meta[mb + 8 + k];
          if (card >= 0 && meta[fb + SUIT[card]] === RANK[card] - 1 && safe(c, card)) {
            meta[mb + 8 + k] = -1; meta[fb + SUIT[card]]++; prog = 1; again = true;
          }
        }
      }
      for (let i = 0; dirty; i++, dirty >>= 1) if (dirty & 1) colHash(c, i);
      return prog;
    }

    function run(st, opt) {
      if (st.t.length !== 8 || st.c.length !== 4 || st.t.some((p) => p.length + 13 > CS)) return null;
      const limit = opt.limit || 250000, ms = opt.ms || 4000, goal = opt.goal || 'win';
      const t0 = now();
      for (let i = 0; i < 8; i++) {
        const p = st.t[i];
        meta[i] = p.length;
        for (let k = 0; k < p.length; k++) col[i * CS + k] = p[k];
        colHash(0, i);
      }
      for (let k = 0; k < 4; k++) meta[8 + k] = st.c[k] < 0 ? -1 : st.c[k];
      for (let s = 0; s < 4; s++) meta[12 + s] = st.f[s];
      if (goal === 'win' && st.f[0] + st.f[1] + st.f[2] + st.f[3] === 52) return { result: 'win', nodes: 0 };
      if (seenKeys.length > (1 << 19)) { seenKeys = new Int32Array(1 << 17); seenMask = (1 << 16) - 1; }
      else seenKeys.fill(0);
      seenSize = 0;
      posHash(0); seenInsert();
      let nodes = 0, steps = 0, top = 0;
      fCur[0] = 0; fEnd[0] = genMoves(0, 0);
      for (;;) {
        if (nodes >= limit || ((++steps & 255) === 0 && now() - t0 > ms)) return { result: 'unknown', nodes };
        const cur = fCur[top];
        if (cur >= fEnd[top]) {
          if (!top) return { result: 'lose', nodes };
          top--;
          continue;
        }
        fCur[top] = cur + 1;
        ensureDepth(top + 1);
        const prog = apply(moveBuf[cur], top);
        if (goal === 'progress' && prog) return { result: 'win', nodes };
        posHash(top + 1);
        if (!seenInsert()) continue;
        nodes++;
        const fb = (top + 1) * 16 + 12;
        if (goal === 'win' && meta[fb] + meta[fb + 1] + meta[fb + 2] + meta[fb + 3] === 52) return { result: 'win', nodes };
        top++;
        fCur[top] = fEnd[top - 1];
        fEnd[top] = genMoves(top, fCur[top]);
      }
    }
    return { run };
  })();

  // ------------------------------------------------------------ Pyramid exhaustive search
  // The same search as dfs() over the PY engine (same moves in the same order, same 'win' / 'progress' goals), with
  // the whole position packed into two ints: hi = pyramid mask | pass << 28 (pass only when passes are limited),
  // lo = removed-talon mask | draw pointer << 24. That key is exact, so the open-addressing visited table has no
  // collisions, and nothing is allocated per position. Returns null for a layout it cannot pack (dfs() then falls
  // back to the generic search).
  const PYX = (() => {
    const imul = Math.imul, clz = Math.clz32;
    const COV = new Int32Array(28), PR = new Uint8Array(28), TR = new Uint8Array(32), ex = new Int32Array(28);
    for (let i = 0; i < 28; i++) { const cv = PYR_COVER[i]; COV[i] = cv.length ? (1 << cv[0]) | (1 << cv[1]) : 0; }
    let sm = new Int32Array(256), sr = new Int32Array(256), sp = new Int32Array(256), sq = new Int32Array(256);
    let fEnd = new Int32Array(256), fCur = new Int32Array(256), moveBuf = new Int32Array(4096);
    let keys = new Int32Array(1 << 17), mask = (1 << 16) - 1, size = 0;
    let tMask = 0, maxP = Infinity, withPass = false;
    const TALON = 32;                                 // talon card k is TALON + k in a move

    const slot = (hi, lo) => {
      let h = imul(hi ^ (lo >>> 13), 0x9e3779b1) ^ imul(lo ^ (hi >>> 16), 0x85ebca6b);
      return (h ^ (h >>> 15)) & mask;
    };
    // true when the position was new (and is now recorded); lo always has bit 30 set, so 0 marks an empty slot
    function insert(hi, lo) {
      if (size * 3 >= (mask + 1) * 2) {
        const old = keys, cap = (mask + 1) << 1;
        keys = new Int32Array(cap * 2); mask = cap - 1;
        for (let s = 0; s < old.length; s += 2) {
          if (!old[s + 1]) continue;
          let k = slot(old[s], old[s + 1]);
          while (keys[k * 2 + 1]) k = (k + 1) & mask;
          keys[k * 2] = old[s]; keys[k * 2 + 1] = old[s + 1];
        }
      }
      let k = slot(hi, lo);
      for (;;) {
        const b = keys[k * 2 + 1];
        if (!b) break;
        if (b === lo && keys[k * 2] === hi) return false;
        k = (k + 1) & mask;
      }
      keys[k * 2] = hi; keys[k * 2 + 1] = lo;
      size++;
      return true;
    }
    const insertAt = (d) => insert(sm[d] | (withPass ? sq[d] << 28 : 0), sr[d] | (sp[d] << 24) | 0x40000000);
    const wasteTop = (r, ptr) => { const w = ~r & tMask & ((1 << ptr) - 1); return w ? 31 - clz(w) : -1; };

    function ensureDepth(d) {
      if (d < sm.length) return;
      const grow = (a) => { const nb = new Int32Array(a.length * 2); nb.set(a); return nb; };
      sm = grow(sm); sr = grow(sr); sp = grow(sp); sq = grow(sq); fEnd = grow(fEnd); fCur = grow(fCur);
    }
    // PY.moves, in the same order: a lone exposed king (pyramid, then waste top), else pyramid pairs, then each
    // reachable talon card (PY.reach order) as a king or paired with an exposed pyramid card.
    // Encoding: kind (0 king, 1 pair) | a << 2 | b << 8, where a talon card k is TALON + k.
    function genMoves(d, start) {
      if (moveBuf.length < start + 512) { const nb = new Int32Array(moveBuf.length * 2 + 512); nb.set(moveBuf); moveBuf = nb; }
      const m = sm[d], r = sr[d], ptr = sp[d];
      let out = start, ne = 0;
      for (let i = 27; i >= 0; i--) if (((m >>> i) & 1) && !(m & COV[i])) ex[ne++] = i;
      for (let a = 0; a < ne; a++) if (PR[ex[a]] === 13) { moveBuf[out++] = ex[a] << 2; return out; }
      const wt = wasteTop(r, ptr);
      if (wt >= 0 && TR[wt] === 13) { moveBuf[out++] = (TALON + wt) << 2; return out; }
      for (let a = 0; a < ne; a++) {
        const ra = PR[ex[a]];
        for (let b = a + 1; b < ne; b++) if (ra + PR[ex[b]] === 13) moveBuf[out++] = 1 | (ex[a] << 2) | (ex[b] << 8);
      }
      const talonCard = (k) => {
        const rk = TR[k];
        if (rk === 13) { moveBuf[out++] = (TALON + k) << 2; return; }
        for (let a = 0; a < ne; a++) if (PR[ex[a]] + rk === 13) moveBuf[out++] = 1 | (ex[a] << 2) | ((TALON + k) << 8);
      };
      if (wt >= 0) talonCard(wt);
      for (let left = ~r & tMask & ~((1 << ptr) - 1); left; left &= left - 1) talonCard(31 - clz(left & -left));
      if (sq[d] < maxP && wt > 0) for (let left = ~r & ((1 << wt) - 1); left; left &= left - 1) talonCard(31 - clz(left & -left));
      return out;
    }
    // writes the position after mv (played from depth d) into depth d + 1; every move removes a card
    function apply(mv, d) {
      const c = d + 1;
      let m = sm[d], r = sr[d], ptr = sp[d], pass = sq[d];
      const take = (x) => {
        if (x < TALON) { m &= ~(1 << x); return; }
        const k = x - TALON;
        if (k !== wasteTop(r, ptr)) { if (k < ptr) pass++; ptr = k + 1; }
        r |= 1 << k;
      };
      take((mv >> 2) & 63);
      if (mv & 1) take(mv >> 8);
      sm[c] = m; sr[c] = r; sp[c] = ptr; sq[c] = pass;
      return 1;
    }

    function run(st, opt) {
      const talon = st.w.concat(st.s.slice().reverse());
      maxP = opt.maxPasses == null ? Infinity : opt.maxPasses;
      withPass = maxP !== Infinity;
      const pass0 = st.pass || 1;
      if (talon.length > 24 || (withPass && (maxP > 15 || pass0 > 15))) return null;
      const limit = opt.limit || 250000, ms = opt.ms || 4000, goal = opt.goal || 'win';
      const t0 = now();
      let m0 = 0;
      for (let i = 0; i < 28; i++) if (st.p[i] >= 0) { m0 |= 1 << i; PR[i] = rankOf(st.p[i]); }
      for (let k = 0; k < talon.length; k++) TR[k] = rankOf(talon[k]);
      tMask = (1 << talon.length) - 1;
      if (keys.length > (1 << 21)) { keys = new Int32Array(1 << 17); mask = (1 << 16) - 1; } else keys.fill(0);
      size = 0;
      sm[0] = m0; sr[0] = 0; sp[0] = st.w.length; sq[0] = pass0;
      if (goal === 'win' && !m0) return { result: 'win', nodes: 0 };
      insertAt(0);
      let nodes = 0, steps = 0, top = 0;
      fCur[0] = 0; fEnd[0] = genMoves(0, 0);
      for (;;) {
        if (nodes >= limit || ((++steps & 255) === 0 && now() - t0 > ms)) return { result: 'unknown', nodes };
        const cur = fCur[top];
        if (cur >= fEnd[top]) {
          if (!top) return { result: 'lose', nodes };
          top--;
          continue;
        }
        fCur[top] = cur + 1;
        ensureDepth(top + 1);
        const prog = apply(moveBuf[cur], top);
        if (goal === 'progress' && prog) return { result: 'win', nodes };
        if (!insertAt(top + 1)) continue;
        nodes++;
        if (goal === 'win' && !sm[top + 1]) return { result: 'win', nodes };
        top++;
        fCur[top] = fEnd[top - 1];
        fEnd[top] = genMoves(top, fCur[top]);
      }
    }
    return { run };
  })();

  // ------------------------------------------------------------ search
  // Best-first search from st. goal 'win' looks for a finished game; goal 'progress' for any move that sends a card
  // home / reveals one / removes one. Returns { result, nodes, plan, best } where result is 'win' | 'lose' | 'unknown'
  // ('lose' only after every reachable position was seen). best is the path to the highest-scoring position.
  function search(variant, st, opt = {}) {
    const E = ENGINES[variant];
    if (!E || !st) return { result: 'unknown', nodes: 0, plan: null, best: null };
    const limit = opt.limit || 50000, ms = opt.ms || 4000, goal = opt.goal || 'win';
    const greedy = opt.greedy !== false;
    const t0 = now();
    const root = E.init(st, opt);
    if (goal === 'win' && E.won(root)) return { result: 'win', nodes: 0, plan: [], best: [] };
    const states = [root], parent = [-1], via = [null], depth = [0], score = [E.score(root)];
    const seen = new Set([hkey(E.key(root))]);
    const heap = makeHeap();
    heap.push(0, score[0]);
    let nodes = 0, bestId = 0, steps = 0;
    const path = (id, tail) => {
      const out = tail ? tail.slice() : [];
      const chunks = [];
      for (let k = id; k > 0; k = parent[k]) chunks.push(via[k]);
      for (let k = chunks.length - 1; k >= 0; k--) out.push(...chunks[k]);
      return out;
    };
    const order = (pri, d) => (greedy ? pri : pri - d * 0.5);
    while (heap.size) {
      if (nodes >= limit || ((++steps & 255) === 0 && now() - t0 > ms)) {
        return { result: 'unknown', nodes, plan: null, best: bestId > 0 ? path(bestId) : null };
      }
      const id = heap.pop();
      const s = states[id];
      nodes++;
      for (const m of E.moves(s)) {
        const r = E.apply(s, m);
        if (goal === 'progress' && r.prog) return { result: 'win', nodes, plan: path(id, r.seq), best: null };
        const k = hkey(E.key(r.s));
        if (seen.has(k)) continue;
        seen.add(k);
        const cid = states.length;
        states.push(r.s); parent.push(id); via.push(r.seq); depth.push(depth[id] + 1);
        const sc = E.score(r.s);
        score.push(sc);
        if (goal === 'win' && E.won(r.s)) return { result: 'win', nodes, plan: path(cid), best: null };
        if (sc > score[bestId]) bestId = cid;
        heap.push(cid, order(sc, depth[cid]));
      }
      // free memory of expanded states we will never revisit (keys stay in `seen`)
      if (id !== bestId) states[id] = null;
    }
    return { result: 'lose', nodes, plan: null, best: bestId > 0 ? path(bestId) : null };
  }

  function rate(variant, deck, opt = {}) {
    const st = deal(variant, deck);
    // FreeCell keys positions without suits here (see FC.key); opt.exact keeps them
    const r = search(variant, st, Object.assign({ limit: 25000, ms: 3000 }, opt, { goal: 'win', suitless: !opt.exact }));
    return { won: r.result === 'win' ? true : r.result === 'lose' ? false : null, nodes: r.nodes };
  }
  function analyze(variant, st, opt = {}) {
    return dfs(variant, st, Object.assign({ limit: 250000, ms: 4000 }, opt, { goal: 'win', exhaustive: true }));
  }
  function progress(variant, st, opt = {}) {
    const r = dfs(variant, st, Object.assign({ limit: 250000, ms: 4000 }, opt, { goal: 'progress', exhaustive: true }));
    return { result: r.result === 'win' ? 'progress' : r.result === 'lose' ? 'stuck' : 'unknown', nodes: r.nodes };
  }
  // opt.winOnly (hints): a full winning line or null, never the best partial line, which may walk into a loss
  function plan(variant, st, opt = {}) {
    const r = search(variant, st, Object.assign({ limit: 60000, ms: 2500 }, opt, { goal: 'win' }));
    if (r.result === 'win') return r.plan;
    if (opt.winOnly) return null;
    return r.best && r.best.length ? r.best : null;
  }

  return { deal, rate, analyze, progress, plan, search, spiderSuit, PYR_COVER, PYR_ROW, TP_COVER, TP_ROW };
}

// eslint-disable-next-line no-unused-vars
const VSolver = variantSolverFactory();
if (typeof module !== 'undefined' && module.exports) module.exports = { variantSolverFactory, VSolver };
