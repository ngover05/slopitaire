/* Slopitaire — wiring for the top bar, start screen, modal buttons and UI sounds. */
'use strict';

// hover ticks on buttons & face-up cards (audio unlocking on the first gesture lives in Sound.boot)
function bindUiSounds() {

  // subtle digital UI & face-up card hover tick delegation
  document.addEventListener('pointerenter', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    const t = e.target;
    if (!t || t.nodeType !== 1) return;
    if (!t.disabled && t.matches('.btn, .cast-opt, .diff-card, .seg button, .theme-opt, .front-opt, .back-opt, .chip.is-auto, .skin-tab, .skin-card, .skins-mood-btn, .skins-open-chip, .gacha-tab, .gacha-filter, .gacha-card, .sc-preview-btn')) {
      Sound.sfx.hover?.();
    } else if (!drag && t.classList.contains('card') && t.classList.contains('up')) {
      Sound.sfx.cardHover?.();
    }
  }, true);
}

// buttons, chips and modal close controls
function bindControls() {
  DOM.chipDiff.onclick = () => { if (G && G.difficulty === 'auto') toggleAutoPause(); };
  DOM.chipDiff.onkeydown = (e) => {
    if (G && G.difficulty === 'auto' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      toggleAutoPause();
    }
  };
  $('#btnNew').onclick = () => { Sound.sfx.click(); requestNewGame(); };
  DOM.btnUndo.onclick = undo;
  DOM.btnHint.onclick = hint;
  const btnAcct = $('#btnAccount');
  if (btnAcct) btnAcct.onclick = () => { Sound.ensure(); openSettings(); };
  const btnQuests = $('#btnQuests');
  if (btnQuests) btnQuests.onclick = () => { Sound.ensure(); Sound.sfx.click?.(); openQuestsModal(); };
  const btnStartQuests = $('#btnStartQuests');
  if (btnStartQuests) btnStartQuests.onclick = () => { Sound.ensure(); Sound.sfx.click?.(); openQuestsModal(); };
  const btnGacha = $('#btnGacha');
  if (btnGacha) btnGacha.onclick = () => { Sound.ensure(); Sound.sfx.click?.(); window.openGachaModal?.('banner'); };
  const btnSkins = $('#btnSkins');
  if (btnSkins) btnSkins.onclick = () => { Sound.ensure(); openSkinsModal(); };
  $('#btnSettings').onclick = () => { Sound.ensure(); openSettings(); Companion.react('settings'); };
  $('#btnSound').onclick = () => {
    Sound.ensure();
    const nextMuted = !settings.muted;
    if (nextMuted) (Sound.sfx.toggleOff || Sound.sfx.click)?.();
    setSetting('muted', nextMuted, true);
    if (!nextMuted) (Sound.sfx.toggleOn || Sound.sfx.click)?.();
    toast(settings.muted ? 'Sound off 🔇' : 'Sound on ♪');
  };
  $('#btnHome').onclick = () => { showStart(); };
  $('#btnAutoFinish').onclick = runAutoFinish;
  $('#btnPlay').onclick = () => {
    Sound.ensure();
    if (G && G.started && !G.won) { hideOverlay('startScreen', true); requestNewGame(); } else newGame();
  };
  $('#btnContinue').onclick = () => {
    Sound.ensure();
    hideOverlay('startScreen');
    if (G && !G.won && G.started) return;
    const sv = Store.get('save', null);
    if (validSave(sv)) loadGame(sv); else newGame();
  };
  $('#btnStartSettings').onclick = () => { Sound.ensure(); openSettings(); };
  const btnStartGacha = $('#btnStartGacha');
  if (btnStartGacha) btnStartGacha.onclick = () => { Sound.ensure(); Sound.sfx.click?.(); window.openGachaModal?.('banner'); };
  const btnStartSkins = $('#btnStartSkins');
  if (btnStartSkins) btnStartSkins.onclick = () => { Sound.ensure(); openSkinsModal(); };
  $('#btnSettingsNew').onclick = () => { hideOverlay('settingsModal', true); hideOverlay('startScreen', true); requestNewGame(); };
  $('#btnWinNew').onclick = () => { Sound.sfx.click(); newGame(); };
  const btnWinGacha = $('#btnWinGacha');
  if (btnWinGacha) btnWinGacha.onclick = () => { Sound.ensure(); Sound.sfx.click?.(); hideOverlay('winModal', true); window.openGachaModal?.('banner'); };
  document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => { hideOverlay(b.dataset.close); }; });
  ['settingsModal', 'skinsModal', 'gachaModal', 'questsModal', 'winModal', 'loseModal', 'confirmModal'].forEach((id) => {
    $('#' + id)?.addEventListener('pointerdown', (e) => { if (e.target.id === id) hideOverlay(id); });
  });
  window.syncGachaBadges?.();
  syncQuestBadges();
  const btnSprite = $('#btnSpriteMode');
  if (btnSprite) {
    btnSprite.onclick = (e) => {
      e.stopPropagation();
      Sound.ensure();
      setSetting('spriteMode', settings.spriteMode === 'full' ? 'corner' : 'full');
      Companion.boing();
    };
  }
}
