// screens.js — DOM overlays: title, busted, pause. Buttons work with mouse,
// touch and keyboard (Enter). All text via i18n, re-applied on language swap.

import { t } from '../ui/i18n.js';

export class Screens {
  constructor(root, handlers) {
    this.root = root;
    this.handlers = handlers;
    this.title = root.querySelector('#screen-title');
    this.busted = root.querySelector('#screen-busted');
    this.pause = root.querySelector('#screen-pause');
    this.statEls = {
      cash: root.querySelector('#stat-cash'),
      missions: root.querySelector('#stat-missions'),
      distance: root.querySelector('#stat-distance'),
      topSpeed: root.querySelector('#stat-topspeed'),
      time: root.querySelector('#stat-time'),
      aiConf: root.querySelector('#stat-aiconf'),
    };
    root.querySelector('#btn-start').addEventListener('click', () => handlers.start());
    root.querySelector('#btn-again').addEventListener('click', () => handlers.start());
    root.querySelector('#btn-resume').addEventListener('click', () => handlers.resume());
    root.querySelector('#btn-lang-title').addEventListener('click', () => handlers.lang());
    root.querySelector('#btn-lang-busted').addEventListener('click', () => handlers.lang());
    this.applyLang();
  }

  applyLang() {
    for (const el of this.root.querySelectorAll('[data-i18n]')) {
      el.textContent = t(el.getAttribute('data-i18n'));
    }
  }

  show(which) {
    this.title.classList.toggle('visible', which === 'title');
    this.busted.classList.toggle('visible', which === 'busted');
    this.pause.classList.toggle('visible', which === 'pause');
  }

  hideAll() {
    this.show(null);
  }

  fillBusted(game, learner) {
    this.statEls.cash.textContent = '$' + game.cash;
    this.statEls.missions.textContent = String(game.stats.missionsDone);
    this.statEls.distance.textContent = (game.stats.distance / 1000).toFixed(1) + ' km';
    this.statEls.topSpeed.textContent = Math.round(game.stats.topSpeed * 0.62) + ' km/h';
    this.statEls.time.textContent = Math.round(game.time) + ' s';
    this.statEls.aiConf.textContent = Math.round(learner.confidence() * 100) + '%';
  }
}
