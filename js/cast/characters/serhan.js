/* Slopitaire — Serhan: profile, sprites, moods and voice lines.
 * PLACEHOLDER: no sprites or dialogue yet. Every mood points at one stand-in image and the lines are generic. */
(() => {
  'use strict';
  const PH = 'images/serhan/placeholder.svg';
  // each line: [shown in bubble, spoken in Japanese, spoken in English]. Events without lines use Cast fallbacks.
  const SERHAN = {
    hello: [
      ["Hey, I'm Serhan. Let's play!", "セルハンだ。さあ、やろう！", "Hey, I am Serhan. Let us play!"],
    ],
    start: [
      ["New deal. Let's go!", "新しいゲームだ。行こう！", "New deal. Let us go!"],
    ],
    place: [
      ["Nice move.", "いい手だ。", "Nice move."],
    ],
    foundation: [
      ["Up it goes!", "上がったな！", "Up it goes!"],
    ],
    reveal: [
      ["Ooh, a new card.", "おっ、新しいカードだ。", "Ooh, a new card."],
    ],
    draw: [
      ["Let's see what's next.", "次は何かな。", "Let us see what is next."],
    ],
    pick: [
      ["Hmm, good choice.", "ふむ、いい選択だ。", "Hmm, good choice."],
    ],
    invalid: [
      ["That doesn't fit.", "それは置けないな。", "That does not fit."],
    ],
    noMoves: [
      ["Looks like we're stuck.", "手詰まりみたいだな。", "Looks like we are stuck."],
    ],
    undo: [
      ["Taking that back.", "やり直しだな。", "Taking that back."],
    ],
    idle: [
      ["Take your time.", "ゆっくりでいいぞ。", "Take your time."],
    ],
    pet: [
      ["Ha, hey!", "はは、おい！", "Ha, hey!"],
    ],
    lost: [
      ["Next time.", "次こそな。", "Next time."],
    ],
    win: [
      ["We won! Great game!", "勝ったぞ！いいゲームだった！", "We won! Great game!"],
    ],
  };

  (window.CastRoster = window.CastRoster || {}).serhan = {
    name: 'Serhan', title: 'Coming Soon', kind: 'girl', gender: 'male',
    voice: { pitch: 0.85, rate: 1.02, slot: 7, gender: 'male' },
    faceStyle: '--fw:150%;--fl:-18%;--ft:0%',
    sprites: {
      corner: {
        normal: PH,
        happy: PH,
        wink: PH,
        oops: PH,
        sad: PH,
        thinking: PH,
        special: PH,
        hype: PH,
        smug: PH,
        shock: PH,
        cheer: PH,
      },
      full: {
        normal: PH,
        happy: PH,
        wink: PH,
        oops: PH,
        sad: PH,
        thinking: PH,
        special: PH,
        hype: PH,
        smug: PH,
        shock: PH,
        cheer: PH,
      },
    },
    skins: {
      default: {
        name: 'Default',
        subtitle: 'Placeholder',
        faceStyle: '--fw:150%;--fl:-18%;--ft:0%',
        sprites: {
          corner: {
            normal: PH,
            happy: PH,
            wink: PH,
            oops: PH,
            sad: PH,
            thinking: PH,
            special: PH,
            hype: PH,
            smug: PH,
            shock: PH,
            cheer: PH,
          },
          full: {
            normal: PH,
            happy: PH,
            wink: PH,
            oops: PH,
            sad: PH,
            thinking: PH,
            special: PH,
            hype: PH,
            smug: PH,
            shock: PH,
            cheer: PH,
          },
        },
      },
      casual: {
        name: 'Casual',
        subtitle: 'Placeholder',
        faceStyle: '--fw:150%;--fl:-18%;--ft:0%',
        sprites: {
          corner: {
            normal: PH,
            happy: PH,
            wink: PH,
            oops: PH,
            sad: PH,
            thinking: PH,
            special: PH,
            hype: PH,
            smug: PH,
            shock: PH,
            cheer: PH,
          },
          full: {
            normal: PH,
            happy: PH,
            wink: PH,
            oops: PH,
            sad: PH,
            thinking: PH,
            special: PH,
            hype: PH,
            smug: PH,
            shock: PH,
            cheer: PH,
          },
        },
      },
    },
    lines: SERHAN,
    moods: {
      hello: 'smug', start: 'smug', startEasy: 'wink', welcome: 'oops', restart: 'thinking',
      draw: 'normal', pick: 'thinking', place: 'happy', reveal: 'wink', clearCol: 'happy', foundation: 'smug',
      combo: 'hype', pet: 'special', idle: 'thinking', invalid: 'oops', undo: 'thinking', undoBlocked: 'sad', noMoves: 'sad', lost: 'sad',
      suitDone: 'cheer', halfway: 'hype', aceFound: 'cheer', musicChange: 'happy', themeChange: 'oops',
      kingPlace: 'smug', fastPlay: 'shock', clutch: 'shock', multiMove: 'smug',
      chain5: 'wink', chain10: 'hype', chain20: 'hype', chain30: 'cheer', almostWon: 'hype', win: 'cheer',
      combo5: 'wink', combo10: 'hype', combo20: 'hype', combo30: 'cheer',
      chainBreak: 'shock', comboBreak: 'shock',
      touchHead: 'oops', touchFace: 'special', touchHands: 'oops', touchTorso: 'shock', touchLegs: 'oops',
    },
  };
})();
