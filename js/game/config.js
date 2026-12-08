/* Slopitaire — static game definitions: difficulties, variants, themes, stat keys and pile counts. */
'use strict';

const DIFF = {
  easy: {
    label: 'Easy', icon: '🌸', solvable: true, undo: true, undoCost: 0, hints: Infinity,
    passes: { 1: Infinity, 3: Infinity }, mult: 1, deals: 'gentle',
    desc: 'Gentle, always-winnable deals ♡ Unlimited undo, hints & redeals.',
  },
  medium: {
    label: 'Medium', icon: '⭐', solvable: false, undo: true, undoCost: 10, hints: 3,
    passes: { 1: 3, 3: Infinity }, mult: 1.5,
    desc: 'Random deals. Undo costs 10 pts, 3 hints. Draw-1 allows 3 passes.',
  },
  hard: {
    label: 'Hard', icon: '🔥', solvable: true, undo: false, undoCost: 0, hints: 0,
    passes: { 1: 1, 3: 3 }, mult: 2, deals: 'tricky',
    desc: 'Tricky winnable deals, no undo, no hints. 1 pass (draw-1) or 3 passes (draw-3).',
  },
  auto: {
    label: 'Auto', icon: '◈', solvable: true, undo: true, undoCost: 0, hints: Infinity,
    passes: { 1: Infinity, 3: Infinity }, mult: 1, autoPlay: true,
    desc: 'Autopilot plays a winnable deal at a steady pace ◈',
  },
};

// Every variant shares the combo engine, pop-ups, companions, saves and the four difficulties. Difficulty keeps its
// meaning everywhere (undo / hints / score ×, and verified deals on Easy, Hard and Auto); each variant adds its own
// rule knobs on top (Spider's suit count, Pyramid's redeal passes).
const VARIANTS = {
  klondike: { label: 'Klondike', icon: '♠', deck: 52, cols: 7, hdiv: 5.5, tagline: 'Build down in alternating colours and send every suit home.' },
  spider: { label: 'Spider', icon: '🕷', deck: 104, cols: 10, hdiv: 5.5, tagline: 'Build King-to-Ace runs of one suit to lift them off the table.' },
  freecell: { label: 'FreeCell', icon: '❄', deck: 52, cols: 8, hdiv: 5.5, tagline: 'Every card starts face up, and four free cells give you room to plan.' },
  pyramid: { label: 'Pyramid', icon: '🔺', deck: 52, cols: 7, hdiv: 6.0, tagline: 'Pair cards that add up to 13 (Kings go alone) to take the pyramid apart.' },
  tripeaks: { label: 'TriPeaks', icon: '⛰', deck: 52, cols: 10, hdiv: 5.4, tagline: 'Play cards one higher or lower than the waste and chain long runs.' },
};
const VARIANT_KEYS = Object.keys(VARIANTS);
const DIFF_DESC = {
  spider: {
    easy: 'Gentle verified deals (1 or 2 suits) ♡ Unlimited undo & hints.',
    medium: 'Random deals. Undo costs 10 pts, 3 hints.',
    hard: 'Tricky verified deals (1 or 2 suits), no undo, no hints.',
    auto: 'Autopilot plays Spider for you ◈',
  },
  freecell: {
    easy: 'Gentle, always-winnable deals ♡ Unlimited undo & hints.',
    medium: 'Random deals. Undo costs 10 pts, 3 hints.',
    hard: 'Tricky winnable deals, no undo, no hints.',
    auto: 'Autopilot solves a winnable deal ◈',
  },
  pyramid: {
    easy: 'Winnable deals, unlimited redeals ♡ Unlimited undo & hints.',
    medium: 'Random deals, 3 passes. Undo costs 10 pts, 3 hints.',
    hard: 'Winnable in 2 passes, no undo, no hints.',
    auto: 'Autopilot pairs off a winnable pyramid ◈',
  },
  tripeaks: {
    easy: 'Gentle winnable deals ♡ Unlimited undo & hints.',
    medium: 'Random deals. Undo costs 10 pts, 3 hints.',
    hard: 'Tricky winnable deals, no undo, no hints.',
    auto: 'Autopilot climbs a winnable deal ◈',
  },
};
const diffDesc = (variant, diff) => DIFF_DESC[variant]?.[diff] || DIFF[diff].desc;

// Pyramid redeal passes per difficulty (Klondike's live in DIFF.passes; TriPeaks never redeals)
const PYRAMID_PASSES = { easy: Infinity, medium: 3, hard: 2, auto: Infinity };

// Solver effort (positions searched) that splits gentle / ordinary / tricky deals, calibrated per variant
const DEAL_NODES = {
  freecell: { gentle: 160, tricky: 750 },
  tripeaks: { gentle: 70, tricky: 400 },
  pyramid: { gentle: 68, tricky: 1200 },
  spider1: { gentle: 160, tricky: 800 },
  spider2: { gentle: 1500, tricky: 6000 },
};
// Klondike's equivalent: gentle = solved within GENTLE_NODES with aces/2s buried at most GENTLE_BURY deep,
// tricky = needs more than OBVIOUS_NODES (see js/game/analysis/deal-finder.js)
const GENTLE_NODES = 110, GENTLE_BURY = 5, OBVIOUS_NODES = 100;

// stats are kept per variant and difficulty; Klondike keeps the bare difficulty keys it always had
const statKey = (variant, diff) => (variant === 'klondike' ? diff : `${variant}_${diff}`);
const STAT_KEYS = VARIANT_KEYS.flatMap((v) => Object.keys(DIFF).map((d) => statKey(v, d)));
const STAT_KEY_SET = new Set(STAT_KEYS);

const SUIT_NAMES = ['Hearts', 'Diamonds', 'Clubs', 'Spades'];
const SUIT_SYMS = ['♥', '♦', '♣', '♠'];

const PILE_COUNTS = {
  klondike: { found: 4, tab: 7, cell: 0, pyr: 0 },
  spider: { found: 8, tab: 10, cell: 0, pyr: 0 },
  freecell: { found: 4, tab: 8, cell: 4, pyr: 0 },
  pyramid: { found: 1, tab: 0, cell: 0, pyr: 28 },
  tripeaks: { found: 0, tab: 0, cell: 0, pyr: 28 },
};

const THEME_DEFS = {
  prism: { icon: '◈', name: 'Prism Core', tone: 'dark', scene: 'circuit', particles: 'diamond', tagline: 'Dark circuit board with mint-green traces & amber pulses', swatch: ['#0a131a', '#122330', '#2ce8a2', '#ffb638'] },
  night: { icon: '🌌', name: 'Astral Violet', tone: 'dark', scene: 'circuit', particles: 'petal', tagline: 'Indigo night with violet traces & coral accents', swatch: ['#121329', '#1c1e3c', '#9d8cff', '#ff8e6e'] },
  sakura: { icon: '🌸', name: 'Neo Blossom', tone: 'light', scene: 'circuit', particles: 'petal', tagline: 'Pastel pink with drifting sakura petals', swatch: ['#fff1f5', '#ffdbe5', '#ff5c8a', '#2ec4b6'] },
  ramune: { icon: '⚡', name: 'Cobalt Surge', tone: 'light', scene: 'circuit', particles: 'petal', tagline: 'Summer sky blue with citrus-gold highlights', swatch: ['#eef5ff', '#cde0ff', '#2979ff', '#ffab00'] },
  matcha: { icon: '🌿', name: 'Jade Circuit', tone: 'light', scene: 'circuit', particles: 'petal', tagline: 'Matcha green with coral accents', swatch: ['#f0fbf5', '#c8eedb', '#1fb879', '#ff7f50'] },
  cafe: { icon: '☕', name: 'Velvet Café', tone: 'dark', scene: 'cafe', particles: 'steam', tagline: 'A kissaten at dusk with caramel lamplight & rising steam', swatch: ['#1a110c', '#2c1d14', '#e8a554', '#d97556'] },
  fantasy: { icon: '✦', name: 'Arcane Sanctum', tone: 'dark', scene: 'fantasy', particles: 'mana', tagline: 'Moonlit mage observatory with gold runes & rising mana motes', swatch: ['#110c21', '#22163e', '#f2c14e', '#4be3d6'] },
  autumn: { icon: '🍁', name: 'Maple Shrine', tone: 'light', scene: 'autumn', particles: 'maple', tagline: 'Kyoto shrine at golden hour with washi paper & red maples', swatch: ['#fdf5e8', '#f0d3aa', '#c43a27', '#d98718'] },
  abyss: { icon: '🪼', name: 'Coral Abyss', tone: 'dark', scene: 'abyss', particles: 'bubble', tagline: 'Deep sea with glowing jellyfish & bubbles', swatch: ['#041224', '#082a4a', '#36e2ff', '#ff6aa8'] },
  synthwave: { icon: '🌇', name: 'Neon Horizon', tone: 'dark', scene: 'synthwave', particles: 'spark', tagline: '80s sunset with a striped sun & chrome grid', swatch: ['#1c071c', '#3b1037', '#ff52b3', '#ff9e3d'] },
  frost: { icon: '❄️', name: 'Winter Glade', tone: 'light', scene: 'frost', particles: 'snow', tagline: 'Alpine frost with ice-fern corners & falling snow', swatch: ['#edf4f8', '#c6dce8', '#097490', '#c93f5d'] },
  rainy: { icon: '🌧️', name: 'Midnight Rain', tone: 'dark', scene: 'rainy', particles: 'rain', tagline: 'Rainy window with streetlamp bokeh & puddle ripples', swatch: ['#131820', '#222b38', '#6ec3f0', '#f2b94b'] },
};
Object.values(THEME_DEFS).forEach((t) => { t.label = `${t.icon} ${t.name}`; });
const THEME_KEYS = Object.keys(THEME_DEFS);
const THEMES = THEME_KEYS.map((k) => [k, THEME_DEFS[k].label]);
const themeTone = (k) => THEME_DEFS[k]?.tone || 'dark';
