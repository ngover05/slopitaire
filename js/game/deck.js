/* Slopitaire — seeded RNG and deck shuffling. */
'use strict';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randSeed = () => (1 + Math.random() * 999998) | 0;
// a repeatable stream of deal numbers: the same base always tries the same deals in the same order (daily shuffles)
function seedSeq(base) { const r = rng(base); return () => (1 + r() * 999998) | 0; }
function shuffledDeck(seed, n = 52) {
  const r = rng(seed), d = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
