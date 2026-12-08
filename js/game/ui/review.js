/* Slopitaire — the post-game review: step through the deal move by move with a rating for each move. */
'use strict';

let reviewing = null;   // { from, positions, k, ctl, review } while the review bar is open

const canReview = () => !!(G && (G.won || G.lost) && G.line && G.line.length && G.difficulty !== 'auto');

function openReview(from) {
  if (!canReview() || reviewing) return;
  clearTimeout(winModalT); clearTimeout(loseModalT);
  stopAutoStep(); clearHints(); clearTimeout(autoT);
  // hide the result modal without clearing it, so exiting the review can bring it straight back
  (OVERLAYS[from] || $('#' + from))?.classList.add('hidden');
  const positions = [...G.line, Object.assign({ t: G.elapsed }, snap())];
  reviewing = { from, positions, k: 0, ctl: null, review: null };
  board.classList.add('reviewing');
  document.body.classList.add('is-reviewing');
  DOM.reviewBar.classList.remove('hidden');
  try {
    reviewing.ctl = analyzeReview(positions, (rv) => {
      if (!reviewing) return;
      reviewing.review = rv;
      renderReview();
    });
  } catch (e) {
    console.error('Game review failed to start', e);
    closeReview();
    toast('Review unavailable for this game');
    return;
  }
  reviewing.review = reviewing.ctl.review;
  reviewGoTo(0, true);
  Sound.sfx.modalOpen?.();
}

// leave the review: board back to the final position; `silent` skips re-opening the result modal (new deal, home)
function closeReview(silent) {
  if (!reviewing) return;
  const r = reviewing;
  reviewing = null;
  r.ctl?.cancel();
  restore(r.positions[r.positions.length - 1]);
  clearReviewMarks();
  board.classList.remove('reviewing');
  document.body.classList.remove('is-reviewing');
  DOM.reviewBar.classList.add('hidden');
  if (silent) return;
  layout({ instant: true }); updateHUD();
  showOverlay(r.from);
}

function clearReviewMarks() {
  board.querySelectorAll('.review-moved').forEach((el) => el.classList.remove('review-moved'));
}

function reviewGoTo(k, instant) {
  if (!reviewing) return;
  const n = reviewing.positions.length - 1;
  k = Math.max(0, Math.min(n, k));
  const step = k !== reviewing.k;
  reviewing.k = k;
  restore(reviewing.positions[k]);
  clearReviewMarks();
  layout({ instant: !!instant || settings.anim === 'off' });
  updateHUD();
  const m = k > 0 ? reviewing.review.moves[k - 1] : null;
  if (m) m.diff.groups.forEach((g) => g.ids.forEach((id) => cards[id].el.classList.add('review-moved')));
  if (step && !instant) Sound.sfx.click?.();
  renderReview();
  // keep the current pip in view
  DOM.reviewPips.querySelector('.rv-pip.is-cur')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}

const fmtClock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function tierBadge(m) {
  if (!m.rating) return '<span class="rv-badge is-pending">… Analyzing</span>';
  const t = REVIEW_TIERS[m.rating];
  return `<span class="rv-badge is-${t.tone}">${t.icon} ${t.label}${m.unsure ? ' <i title="The solver could not settle this position in time">?</i>' : ''}</span>`;
}

function renderReview() {
  if (!reviewing) return;
  const { review: rv, k, positions } = reviewing;
  const n = positions.length - 1, s = rv.summary;
  // summary line
  const pct = Math.round((rv.progress || 0) * 100);
  const chips = s ? ['best', 'good', 'inaccuracy', 'missed', 'blunder']
    .filter((key) => s.counts[key])
    .map((key) => `<span class="rv-chip is-${REVIEW_TIERS[key].tone}">${REVIEW_TIERS[key].icon} ${s.counts[key]}</span>`)
    .join('') : '';
  DOM.reviewSummary.innerHTML =
    `<span class="rv-title">◈ GAME REVIEW</span>` +
    (s && s.accuracy !== null ? `<span class="rv-acc"><b>${s.accuracy}%</b> accuracy</span>` : '') +
    chips +
    (s && s.noReturn ? `<button type="button" class="rv-chip is-blunder rv-jump" data-k="${s.noReturn}">Point of no return · move ${s.noReturn}</button>` : '') +
    (s && s.noReturnRange ? `<button type="button" class="rv-chip is-blunder rv-jump" data-k="${s.noReturnRange[0]}">Win slipped away · moves ${s.noReturnRange[0]} to ${s.noReturnRange[1]}</button>` : '') +
    (s && s.undos ? `<span class="rv-chip">↶ ${s.undos} undo${s.undos === 1 ? '' : 's'}</span>` : '') +
    (rv.done ? '' : `<span class="rv-progress"><span style="transform:scaleX(${(rv.progress || 0).toFixed(3)})"></span><em>Analyzing ${pct}%</em></span>`);
  // current move
  const m = k > 0 ? rv.moves[k - 1] : null;
  DOM.reviewMove.innerHTML = m
    ? `<span class="rv-count">Move <b>${k}</b> / ${n}</span>${tierBadge(m)}` +
      `<span class="rv-label">${m.label}</span><span class="rv-time">${fmtClock(m.t)}</span>` +
      (m.suggestLabel ? `<span class="rv-suggest">${m.rating === 'missed' ? 'Stronger' : 'Solver line'}: <b>${m.suggestLabel}</b></span>` : '')
    : `<span class="rv-count">Start · ${n} move${n === 1 ? '' : 's'}</span><span class="rv-label">Step forward with ▶ or the → key</span>`;
  // move strip
  DOM.reviewPips.innerHTML = rv.moves.map((mv) => {
    const tone = mv.rating ? REVIEW_TIERS[mv.rating].tone : 'pending';
    const tip = `${mv.i}. ${mv.label}${mv.rating ? ' · ' + REVIEW_TIERS[mv.rating].label : ''}`;
    return `<button type="button" class="rv-pip is-${tone}${mv.i === k ? ' is-cur' : ''}" data-k="${mv.i}" title="${tip}" aria-label="${tip}"></button>`;
  }).join('');
  DOM.btnReviewPrev.disabled = DOM.btnReviewFirst.disabled = k === 0;
  DOM.btnReviewNext.disabled = DOM.btnReviewLast.disabled = k === n;
}

function bindReview() {
  DOM.btnReviewFirst.onclick = () => reviewGoTo(0);
  DOM.btnReviewPrev.onclick = () => reviewGoTo(reviewing ? reviewing.k - 1 : 0);
  DOM.btnReviewNext.onclick = () => reviewGoTo(reviewing ? reviewing.k + 1 : 0);
  DOM.btnReviewLast.onclick = () => reviewGoTo(Infinity);
  DOM.btnReviewExit.onclick = () => { Sound.sfx.click?.(); closeReview(); };
  const jump = (e) => { const b = e.target.closest('[data-k]'); if (b) reviewGoTo(+b.dataset.k); };
  DOM.reviewPips.addEventListener('click', jump);
  DOM.reviewSummary.addEventListener('click', jump);
  const btnWinReview = $('#btnWinReview');
  if (btnWinReview) btnWinReview.onclick = () => { Sound.sfx.click?.(); openReview('winModal'); };
}

// arrow keys step, Home / End jump, Esc leaves; returns true when the key was used by the review
function reviewKey(e) {
  if (!reviewing) return false;
  const k = reviewing.k;
  switch (e.key) {
    case 'ArrowLeft': reviewGoTo(k - 1); break;
    case 'ArrowRight': reviewGoTo(k + 1); break;
    case 'Home': reviewGoTo(0); break;
    case 'End': reviewGoTo(Infinity); break;
    case 'Escape': closeReview(); break;
    default: return true;   // swallow every other shortcut while reviewing
  }
  e.preventDefault();
  return true;
}
