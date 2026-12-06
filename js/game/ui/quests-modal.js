/* Slopitaire — the Daily Quests modal, and the quest badges on the top bar and start screen. */
'use strict';

let questsTick = null;
const fmtCountdown = (s) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
};

function renderQuestsModal() {
  const body = $('#questsBody'), sub = $('#questsSub');
  if (!body) return;
  const t = Quests.today(), V = VARIANTS[t.variant];
  if (sub) {
    sub.innerHTML = `<span>${t.cleared} / ${t.total} cleared</span><span>Resets in <b>${fmtCountdown(t.resetsIn)}</b></span>`;
  }
  const modeOf = (s) => (s.variant === 'klondike' ? `Draw ${s.draw}` : s.variant === 'spider' ? `${s.suits} suit${s.suits > 1 ? 's' : ''}` : V.label);
  const shuffleCards = t.shuffles.map((s) => {
    const d = DIFF[s.diff];
    return `<div class="qs-card${s.done ? ' is-done' : ''}" data-diff="${s.diff}">` +
      `<div class="qs-top"><span class="qs-ic">${d.icon}</span><span class="qs-diff">${d.label}</span></div>` +
      `<div class="qs-mode">${esc(modeOf(s))}${DIFF[s.diff].solvable ? ' · verified' : ''}</div>` +
      `<div class="qs-reward">${s.done ? '✓ Cleared' : `+${s.reward} 💎`}</div>` +
      `<button type="button" class="btn${s.done ? '' : ' primary'} qs-play" data-daily="${s.diff}">${s.done ? 'Replay' : 'Play ▶'}</button>` +
    `</div>`;
  }).join('');
  const rows = t.quests.map((q) => {
    const pct = Math.round((q.progress / q.need) * 100);
    return `<div class="quest-row${q.done ? ' is-done' : ''}">` +
      `<span class="qr-ic">${q.done ? '✓' : q.icon}</span>` +
      `<div class="qr-main">` +
        `<div class="qr-title">${esc(q.title)}</div>` +
        `<div class="qr-desc">${esc(q.desc)}</div>` +
        (q.need > 1 ? `<div class="qr-bar"><div class="qr-fill" style="width:${pct}%"></div><span>${q.progress} / ${q.need}</span></div>` : '') +
      `</div>` +
      `<span class="qr-reward">+${q.reward} 💎</span>` +
      (q.done ? '' : `<button type="button" class="btn qr-go" data-variant="${q.variant || ''}">Go ▶</button>`) +
    `</div>`;
  }).join('');
  body.innerHTML =
    `<h3>📅 Daily Shuffle · ${V.icon} ${V.label}</h3>` +
    `<p class="quests-note">Today's game for everyone: one deal per difficulty, the same shuffle for every player. Tomorrow rotates to a new game.</p>` +
    `<div class="qs-grid">${shuffleCards}</div>` +
    `<h3>✦ Quests</h3>` +
    `<div class="quest-list">${rows}</div>` +
    `<div class="quest-sweep${t.sweep ? ' is-done' : ''}">` +
      `<span>${t.sweep ? '✓ Daily sweep claimed' : `Clear all ${t.total} for a bonus`}</span>` +
      `<b>+${t.sweepReward} 💎</b>` +
    `</div>` +
    `<p class="quests-note">Rewards are Gems, paid the moment you clear a quest. Spend 100 💎 on a Prism Pull in the gacha. Auto (autopilot) wins don't count.</p>`;
  body.querySelectorAll('[data-daily]').forEach((b) => {
    b.onclick = () => { Sound.ensure(); Sound.sfx.click?.(); hideOverlay('questsModal', true); playDaily(b.dataset.daily); };
  });
  body.querySelectorAll('.qr-go').forEach((b) => {
    b.onclick = () => {
      Sound.ensure(); Sound.sfx.click?.();
      if (b.dataset.variant && settings.variant !== b.dataset.variant) setSetting('variant', b.dataset.variant, true);
      if (settings.difficulty === 'auto') setSetting('difficulty', 'easy', true);
      hideOverlay('questsModal', true);
      showStart();
    };
  });
}

function openQuestsModal() {
  renderQuestsModal();
  showOverlay('questsModal');
  clearInterval(questsTick);
  questsTick = setInterval(() => {
    if ($('#questsModal')?.classList.contains('hidden')) { clearInterval(questsTick); questsTick = null; return; }
    renderQuestsModal();
  }, 30000);
}

function syncQuestBadges() {
  const left = Quests.remaining();
  const badge = $('#questsBadge');
  if (badge) { badge.textContent = left ? String(left) : ''; badge.classList.toggle('hidden', !left); }
  const btn = $('#btnQuests');
  if (btn) btn.title = left ? `Daily quests (Q) — ${left} left today` : 'Daily quests (Q) — all cleared ✓';
  const chip = $('#startQuestsCount');
  if (chip) { chip.textContent = left ? String(left) : '✓'; chip.classList.remove('hidden'); }
}
Quests.onChange(() => {
  syncQuestBadges();
  if (!$('#questsModal')?.classList.contains('hidden')) renderQuestsModal();
});
// the day can roll over while the game stays open
setInterval(syncQuestBadges, 60000);
