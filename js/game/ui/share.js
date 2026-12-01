/* Slopitaire — copy a short, spoiler-free text summary of the finished deal to share. */
'use strict';

let shareResult = null;   // { won, grade?, finalScore? } — set when a result modal opens

function shareBar(done, total) {
  const n = 10, filled = done >= total ? n : Math.min(n - 1, Math.round((done / total) * n));
  return '🟩'.repeat(filled) + '⬛'.repeat(n - filled);
}

function buildShareText() {
  if (!G || !(G.won || G.lost)) return '';
  const r = shareResult || { won: G.won };
  const d = DIFF[G.difficulty], v = VARIANTS[G.variant];
  const prog = progressOf();
  if (r.won) prog.done = prog.total;
  const pct = Math.round((prog.done / prog.total) * 100);
  const time = fmtTime(G.elapsed) === '—' ? '0:00' : fmtTime(G.elapsed);
  const combo = G.variant === 'tripeaks' ? (G.bestRun || G.maxChain || 0) : (G.maxChain || 0);
  const score = (r.won && r.finalScore !== undefined ? r.finalScore : G.score).toLocaleString();
  const lines = [
    `Slopitaire ${v.icon} ${G.variant === 'klondike' ? 'Klondike · ' : ''}${modeText()}`,
    `${d.icon} ${d.label} · Deal #${G.seed}`,
    r.won ? `🏆 VICTORY · Rank ${r.grade || '—'}` : `💀 DEADLOCK · ${prog.done}/${prog.total} ${prog.unit.toLowerCase()}`,
    `${shareBar(prog.done, prog.total)} ${pct}%`,
    `⏱ ${time} · ${G.moves} moves · ×${combo} ${G.variant === 'tripeaks' ? 'run' : 'combo'}`,
    `💎 ${score} pts`,
  ];
  return lines.join('\n');
}

// clipboard API first; fall back to a hidden textarea for contexts where it is blocked
async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch (_) { /* fall through */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
  ta.remove();
  return ok;
}

async function shareGame(btn) {
  const text = buildShareText();
  if (!text) return;
  Sound.sfx.click?.();
  const ok = await copyText(text);
  toast(ok ? 'Result copied — paste it anywhere ♡' : 'Could not copy to the clipboard');
  if (ok && btn) {
    const label = btn.dataset.label || btn.textContent;
    btn.dataset.label = label;
    btn.textContent = '✓ Copied!';
    clearTimeout(btn._shareT);
    btn._shareT = setTimeout(() => { btn.textContent = label; }, 1600);
  }
}
