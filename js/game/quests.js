/* Slopitaire — daily quests: three rotating goals plus the Daily Shuffle, one shared deal per difficulty. */
'use strict';

// Everything about a day is derived from its local date, so every player sees the same quests and the same three
// daily deals. Only progress is stored. Autopilot (Auto difficulty) wins never count.
const Quests = (() => {
  const SHUFFLE_DIFFS = ['easy', 'medium', 'hard'];
  // rewards are Gems (100 buys a Prism Pull)
  const QUEST_REWARD = 15;
  const SHUFFLE_REWARD = { easy: 25, medium: 50, hard: 100 };
  const SWEEP_REWARD = 50;
  // Spider's daily suit count per difficulty (verified deals need 1–2 suits); Klondike's daily is always Draw 1
  const SHUFFLE_SUITS = { easy: 1, medium: 2, hard: 2 };
  // score / time targets per variant: [low, high, step], drawn fresh each day
  const SCORE_RANGE = {
    klondike: [1750, 2750, 250], spider: [1500, 2500, 250], freecell: [1750, 2750, 250],
    pyramid: [1250, 2250, 250], tripeaks: [1250, 2250, 250],
  };
  const TIME_RANGE = {
    klondike: [240, 360, 30], spider: [480, 720, 60], freecell: [240, 360, 30],
    pyramid: [180, 300, 30], tripeaks: [150, 240, 30],
  };

  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayNum = (key) => { const [y, m, d] = key.split('-').map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); };
  function hash32(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  const clock = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;
  const vName = (v) => `${VARIANTS[v].icon} ${VARIANTS[v].label}`;

  // ---- what today holds (pure functions of the date) ----
  const shuffleVariant = (day) => VARIANT_KEYS[dayNum(day) % VARIANT_KEYS.length];
  function shuffleSetup(day, diff) {
    const variant = shuffleVariant(day);
    return {
      day, diff, variant,
      draw: 1,
      suits: variant === 'spider' ? SHUFFLE_SUITS[diff] : 1,
      seedBase: (hash32(`shuffle|${day}|${diff}`) % 999998) + 1,
    };
  }
  function questDefs(day) {
    const r = rng(hash32(`quests|${day}`));
    const vs = VARIANT_KEYS.slice();
    for (let i = vs.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [vs[i], vs[j]] = [vs[j], vs[i]]; }
    const draw = ([lo, hi, st]) => lo + st * Math.floor(r() * (Math.floor((hi - lo) / st) + 1));
    const winAny = r() < 0.4;
    const sv = vs[1], tv = vs[2];
    const score = draw(SCORE_RANGE[sv]), time = draw(TIME_RANGE[tv]);
    return [
      winAny
        ? { id: 'win', icon: '🏆', variant: null, need: 3, reward: QUEST_REWARD, title: 'Triple Clear', desc: 'Win 3 games of any kind' }
        : { id: 'win', icon: '🏆', variant: vs[0], need: 1, reward: QUEST_REWARD, title: `${VARIANTS[vs[0]].label} Clear`, desc: `Win a game of ${vName(vs[0])}` },
      { id: 'score', icon: '💯', variant: sv, need: 1, target: score, reward: QUEST_REWARD, title: 'High Scorer', desc: `Win ${vName(sv)} with ${score.toLocaleString()}+ points` },
      { id: 'time', icon: '⏱', variant: tv, need: 1, target: time, reward: QUEST_REWARD, title: 'Speed Run', desc: `Win ${vName(tv)} in under ${clock(time)}` },
    ];
  }

  // ---- stored progress ----
  const fresh = (day) => ({ v: 1, day, wins: 0, done: {}, shuffles: {}, sweep: false });
  let state = null;
  const listeners = new Set();
  function load() {
    const today = dayKey();
    if (state && state.day === today) return state;
    const raw = Store.get('quests', null);
    state = raw && raw.v === 1 && raw.day === today
      ? Object.assign(fresh(today), raw, { done: Object.assign({}, raw.done), shuffles: Object.assign({}, raw.shuffles) })
      : fresh(today);
    return state;
  }
  function save() { Store.set('quests', state); listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }

  function today() {
    const s = load();
    const quests = questDefs(s.day).map((q) => {
      const done = !!s.done[q.id];
      const progress = done ? q.need : q.id === 'win' && !q.variant ? Math.min(q.need, s.wins) : 0;
      return Object.assign({}, q, { done, progress });
    });
    const shuffles = SHUFFLE_DIFFS.map((diff) => Object.assign(shuffleSetup(s.day, diff), {
      done: !!s.done['shuffle_' + diff], reward: SHUFFLE_REWARD[diff],
    }));
    const total = quests.length + shuffles.length;
    const cleared = quests.filter((q) => q.done).length + shuffles.filter((q) => q.done).length;
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    return {
      day: s.day, variant: shuffleVariant(s.day), quests, shuffles, total, cleared,
      sweep: s.sweep, sweepReward: SWEEP_REWARD, resetsIn: Math.max(0, Math.round((midnight - Date.now()) / 1000)),
    };
  }
  const remaining = () => { const t = today(); return t.total - t.cleared; };

  // the deal to start for today's shuffle on one difficulty: a cached seed if this device already found it
  function dailySetup(diff) {
    if (!SHUFFLE_DIFFS.includes(diff)) return null;
    const s = load(), setup = shuffleSetup(s.day, diff), known = s.shuffles[diff];
    if (known && known.seed) return Object.assign(setup, { seed: known.seed, verified: !!known.verified });
    // Medium deals are plain random: the first deal of the day's stream, no solver needed
    if (!DIFF[diff].solvable) return Object.assign(setup, { seed: seedSeq(setup.seedBase)(), verified: false });
    return setup;
  }
  function rememberShuffle(day, diff, seed, verified) {
    const s = load();
    if (s.day !== day || !verified) return;   // only cache a proven deal, so a timed-out search is retried next time
    s.shuffles[diff] = { seed, verified: true };
    save();
  }

  // called on every win; returns the quests it completed (their Gems are already granted)
  function onWin(g) {
    if (!g || g.difficulty === 'auto') return [];
    const s = load(), t = today(), out = [];
    const finish = (id, title, reward) => {
      if (s.done[id]) return;
      s.done[id] = true;
      out.push({ id, title, reward });
    };
    s.wins++;
    t.quests.forEach((q) => {
      if (q.variant && q.variant !== g.variant) return;
      if (q.id === 'win' && s.wins >= q.need) finish(q.id, q.desc, q.reward);
      if (q.id === 'score' && g.finalScore >= q.target) finish(q.id, q.desc, q.reward);
      if (q.id === 'time' && g.elapsed < q.target) finish(q.id, q.desc, q.reward);
    });
    if (g.daily && g.daily.day === s.day && SHUFFLE_DIFFS.includes(g.daily.diff)) {
      finish('shuffle_' + g.daily.diff, `Daily Shuffle · ${DIFF[g.daily.diff].label}`, SHUFFLE_REWARD[g.daily.diff]);
    }
    const all = t.quests.every((q) => s.done[q.id]) && SHUFFLE_DIFFS.every((d) => s.done['shuffle_' + d]);
    if (all && !s.sweep) { s.sweep = true; out.push({ id: 'sweep', title: 'Daily sweep: every quest cleared', reward: SWEEP_REWARD }); }
    const gems = out.reduce((n, q) => n + q.reward, 0);
    if (gems && typeof Gacha !== 'undefined' && Gacha.grantGems) Gacha.grantGems(gems);
    save();
    return out;
  }

  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  return { SHUFFLE_DIFFS, dayKey, today, remaining, dailySetup, rememberShuffle, onWin, onChange, clock };
})();
window.Quests = Quests;
