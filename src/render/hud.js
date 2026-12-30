// hud.js — DOM-based HUD: speed, cash, heat, mission banner + timer, toasts.
// Updated at ~12 Hz from main loop. All strings via i18n; strictly uses
// textContent / DOM nodes (zero innerHTML) for XSS hygiene.

import { t } from '../ui/i18n.js';

export class HUD {
  /**
   * @param {Document} root
   */
  constructor(root) {
    this.speedEl = root.querySelector('#hud-speed');
    this.cashEl = root.querySelector('#hud-cash');
    this.heatEl = root.querySelector('#hud-heat');
    this.missionEl = root.querySelector('#hud-mission');
    this.timerEl = root.querySelector('#hud-timer');
    this.timerBar = root.querySelector('#hud-timer-bar');
    this.toastsEl = root.querySelector('#hud-toasts');
    this.acc = 0;

    // Pre-build mission banner nodes to avoid innerHTML and per-frame DOM churn.
    this._mKind = root.createElement('b');
    this._mSep1 = root.createTextNode('');
    this._mReward = root.createElement('span');
    this._mReward.className = 'reward';
    this.missionEl.textContent = '';
    this.missionEl.append(this._mKind, this._mSep1, this._mReward);
  }

  toast(text, cls = 'toast-info') {
    const el = document.createElement('div');
    el.className = `toast ${cls}`;
    el.textContent = text;
    this.toastsEl.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 400);
    }, 2600);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstChild.remove();
  }

  update(game, dt) {
    this.acc += dt;
    if (this.acc < 0.085) return;
    this.acc = 0;

    const kmh = Math.round(game.player.speed * 0.62);
    this.speedEl.textContent = String(kmh);
    this.speedEl.classList.toggle('hot', kmh > 160);

    this.cashEl.textContent = '$' + game.cash;

    const heat = Math.min(6, game.heat);
    const pips = Math.floor(heat);
    let s = '';
    for (let i = 0; i < 6; i++) s += i < pips ? '★' : '☆';
    this.heatEl.textContent = s;
    this.heatEl.classList.toggle('hot', pips >= 1);

    const m = game.mission;
    if (m && !m.done && !m.failed) {
      const kind = m.kind === 'checkpoint'
        ? `${t('missionCheckpoint')} ${m.gatesDone + 1}/${m.gates.length}`
        : t('mission' + (m.kind === 'delivery' ? 'Delivery' : 'Fare'));
      const phase = m.kind === 'checkpoint'
        ? `${t('missionNextGate')} ${m.gatesDone + 1}`
        : m.phase === 0 ? t('missionPickup') : t('missionDropoff');
      this._mKind.textContent = kind;
      this._mSep1.textContent = ` · ${phase} · `;
      this._mReward.textContent = `$${m.reward}`;
      const frac = Math.max(0, Math.min(1, m.timeLeft / m.timeLimit));
      this.timerBar.style.width = `${frac * 100}%`;
      this.timerBar.style.background = frac < 0.25 ? '#ff5a5a' : '#ffd24a';
      this.timerEl.textContent = `${m.timeLeft.toFixed(1)}s`;
    } else {
      this._mKind.textContent = t('toastNewMission');
      this._mSep1.textContent = '';
      this._mReward.textContent = '';
      this.timerBar.style.width = '0%';
      this.timerEl.textContent = '';
    }
  }
}
