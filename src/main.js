// main.js — browser bootstrap, fixed-step accumulator loop, and event routing
// (sim -> fx / audio / HUD). The simulation advances strictly in fixed STEP
// increments so runs are reproducible; rendering is a pure read of sim state.

import { Game, STEP } from './sim/game.js';
import { CAR_TUNING } from './sim/car.js';
import { Camera } from './render/camera.js';
import { CityRenderer } from './render/city.js';
import { Particles, drawVignette } from './render/fx.js';
import { Minimap } from './render/minimap.js';
import { AIPanel } from './render/panel.js';
import { HUD } from './render/hud.js';
import { Screens } from './ui/screens.js';
import { InputController } from './ui/input.js';
import { Synth } from './audio/synth.js';
import {
  drawPlayer,
  drawPolice,
  drawTraffic,
  drawPeds,
  drawSkids,
  drawBarriers,
  drawMission,
  drawPredictedRoute,
} from './render/actors.js';
import { setLang, getLang, t } from './ui/i18n.js';

const params = new URLSearchParams(location.search);
const SEED = Number.parseInt(params.get('seed') || '20261213', 10) || 20261213;
const LEARNING = params.get('ai') !== '0'; // ?ai=0 compares against the static chief

const root = document;
const canvas = root.getElementById('game');
const ctx = canvas.getContext('2d');

const input = new InputController(root);
const synth = new Synth();
const particles = new Particles();
const hud = new HUD(root);
let screens = null;
let camera = null;
let city = null;
let minimap = null;
let panel = null;

let game = null;
let learner = null; // memory carried across runs — the AI remembers you
let episode = 0;
let state = 'title'; // 'title' | 'drive' | 'busted' | 'pause'
let lastT = performance.now();
let acc = 0;
let pausedFrom = 'drive';

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (camera) camera.resize(window.innerWidth, window.innerHeight);
}

function newRun() {
  episode++;
  game = new Game(SEED, { learning: LEARNING, episode, learner: learner || undefined });
  learner = game.learner;
  if (!city || city.world !== game.world) {
    city = new CityRenderer(game.world);
    camera = new Camera(window.innerWidth, window.innerHeight);
    minimap = new Minimap(game.world, root.getElementById('minimap'));
    panel = new AIPanel(root.getElementById('ai-panel'));
  }
  camera.x = game.player.x;
  camera.y = game.player.y;
  camera.shake = 0;
  acc = 0;
  particles.list.length = 0;
  state = 'drive';
  screens.hideAll();
}

function onEvent(ev) {
  if (typeof ev === 'string') {
    window.__npEventLog.push({ t: game.time, ev });
    switch (ev) {
      case 'skid':
        particles.spawn(game.player.x, game.player.y, 2, { color: 'rgba(190,200,215,0.28)', speed: 30, life: 0.9, size: 7 });
        break;
      case 'pickup':
        synth.play('pickup');
        hud.toast(t('toastPickup'), 'toast-good');
        break;
      case 'mission_complete':
        synth.play('mission_complete');
        hud.toast(`${t('toastComplete')} +$${game.mission.reward}`, 'toast-good');
        break;
      case 'mission_fail':
        synth.play('mission_fail');
        hud.toast(t('toastFail'), 'toast-bad');
        break;
      case 'gate':
        synth.play('gate');
        hud.toast(t('toastGate'), 'toast-good');
        break;
      case 'new_mission':
        synth.play('new_mission');
        hud.toast(t('toastNewMission'), 'toast-info');
        break;
      case 'near_miss':
        synth.play('near_miss');
        break;
      case 'traffic_hit':
        camera.addShake(0.35);
        particles.spawn(game.player.x, game.player.y, 8, { color: 'rgba(255,190,90,0.7)', speed: 130, life: 0.5, size: 4 });
        break;
      case 'ped_hit':
        camera.addShake(0.4);
        synth.play('crash');
        break;
      case 'barrier_hit':
        synth.play('barrier_hit');
        camera.addShake(0.5);
        hud.toast(t('toastBarrier'), 'toast-bad');
        break;
      case 'busted':
        synth.play('busted');
        camera.addShake(0.8);
        state = 'busted';
        screens.fillBusted(game, learner);
        screens.show('busted');
        hud.toast(t('toastBusted'), 'toast-bad');
        break;
      default:
        break;
    }
  } else if (ev && ev.type === 'crash') {
    synth.play('crash');
    camera.addShake(Math.min(1, ev.impact / 320));
    particles.spawn(game.player.x, game.player.y, 14, { color: 'rgba(255,170,60,0.8)', speed: 170, life: 0.55, size: 4 });
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;

  if (state === 'drive') {
    const controls = input.update();
    game.inputBrakeHint = controls.brake > 0;
    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 5) {
      acc -= STEP;
      steps++;
      for (const ev of game.step(STEP, controls)) onEvent(ev);
      if (state !== 'drive') break;
    }
  } else {
    input.update();
  }

  const driving = state === 'drive';
  let sirenLevel = 0;
  if (driving) {
    for (const pc of game.police) {
      if (pc.siren) {
        const d = Math.hypot(pc.x - game.player.x, pc.y - game.player.y);
        sirenLevel = Math.max(sirenLevel, 1 - d / 700);
      }
    }
  }
  const drifting = driving && Math.abs(game.player.vlat) > CAR_TUNING.SKID_SPEED && game.player.speed > 110;
  synth.update(dt, { speed: driving ? game.player.speed : 0, drifting, sirenLevel });

  camera.follow(game.player, dt);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  ctx.save();
  ctx.fillStyle = '#070a14';
  ctx.fillRect(0, 0, vw, vh);
  ctx.translate(camera.ox(), camera.oy());
  ctx.scale(camera.zoom, camera.zoom);
  city.draw(ctx, camera, vw, vh);
  drawSkids(ctx, camera, game.skids, game.time);
  drawBarriers(ctx, game, game.time);
  drawMission(ctx, game, now / 1000);
  drawPredictedRoute(ctx, game, game.dispatcher);
  drawTraffic(ctx, camera, game.traffic);
  drawPeds(ctx, camera, game.peds, now / 1000);
  drawPolice(ctx, camera, game.police);
  drawPlayer(ctx, camera, game);
  particles.update(dt);
  particles.draw(ctx, camera);
  ctx.restore();
  drawVignette(ctx, vw, vh);

  hud.update(game, dt);
  minimap.draw(game, learner);
  panel.draw(game, learner, game.dispatcher, dt);
}

function updateSeedLabel() {
  root.getElementById('seed-label').textContent = `${t('seedLabel')} ${SEED}${LEARNING ? '' : ' · AI=STATIC'}`;
}

function startGame() {
  if (!synth.init()) { /* audio stays off; game still runs */ }
  if (state === 'title' || state === 'busted') newRun();
  else if (state === 'pause') { acc = 0; state = pausedFrom; screens.hideAll(); }
}

function togglePause() {
  if (state === 'drive') { pausedFrom = 'drive'; state = 'pause'; screens.show('pause'); }
  else if (state === 'pause') { acc = 0; state = 'drive'; screens.hideAll(); }
}

function toggleLang() {
  setLang(getLang() === 'en' ? 'zh' : 'en');
  screens.applyLang();
  updateSeedLabel();
}

input.onAction = (a) => {
  if (a === 'start') startGame();
  else if (a === 'pause') togglePause();
  else if (a === 'mute') synth.setMuted(!synth.muted);
  else if (a === 'panel') {
    const el = root.getElementById('ai-panel');
    el.classList.toggle('hidden');
  } else if (a === 'lang') toggleLang();
};

screens = new Screens(root, { start: startGame, resume: togglePause, lang: toggleLang });
resize();
window.addEventListener('resize', resize);
updateSeedLabel();
game = new Game(SEED, { learning: LEARNING, episode: 0 });
learner = game.learner;
city = new CityRenderer(game.world);
camera = new Camera(window.innerWidth, window.innerHeight);
camera.x = game.player.x;
camera.y = game.player.y;
minimap = new Minimap(game.world, root.getElementById('minimap'));
panel = new AIPanel(root.getElementById('ai-panel'));
screens.show('title');
requestAnimationFrame(frame);

// debug / capture hooks (used by automated smoke & capture scripts; harmless in play)
window.__npEventLog = [];
window.__NP = {
  seed: SEED,
  learning: LEARNING,
  get game() { return game; },
  get state() { return state; },
  get learner() { return learner; },
  input,
  start: startGame,
  setControls(c) {
    input.controls.throttle = c.throttle || 0;
    input.controls.brake = c.brake || 0;
    input.controls.steer = c.steer || 0;
    input.controls.handbrake = c.handbrake || 0;
  },
};
