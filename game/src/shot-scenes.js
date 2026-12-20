// shot-scenes.js — deterministic frames for the entry screenshots.
// One job: ?shot=cover|cockpit|scoop|landing&seed=1 puts the real game
// into a named, repeatable moment — same plane, same fire, same smoke —
// so the four screenshots are honest renders of the game's own code and
// can be retaken after any visual change to prove the change helped.
// Nothing here is a mock-up: every scene is a state the player can reach.

import { makeRng } from './rng-seeded.js';
import { wingFireAnchor } from './aircraft-art.js';

export const SHOT_NAMES = ['cover', 'cockpit', 'scoop', 'landing'];

export function parseShotParams(search) {
  const params = new URLSearchParams(search || '');
  const shot = params.get('shot');
  const seed = Number.parseInt(params.get('seed') || '1', 10);
  return {
    shot: SHOT_NAMES.includes(shot) ? shot : null,
    seed: Number.isFinite(seed) ? seed : 1,
  };
}

function smokeTrail(state, rng, count, anchorX, anchorY, spread = 1) {
  for (let i = 0; i < count; i++) {
    const t = i / count;
    state.particles.push({
      kind: 'smoke',
      x: anchorX + t * 235 * spread + rng.range(-26, 26) * (0.4 + t),
      y: anchorY + t * 128 * spread + rng.range(-16, 16),
      vx: 26, vy: 64,
      life: 2.6 - t * 1.5,
      maxLife: 2.6,
      size: 17 + t * 52,
      rot: rng.range(0, Math.PI),
    });
  }
  for (let i = 0; i < Math.round(count * 0.55); i++) {
    state.particles.push({
      kind: 'ember',
      x: anchorX + rng.range(-70, 130),
      y: anchorY + rng.range(-6, 150),
      vx: rng.range(-16, 42), vy: rng.range(30, 96),
      life: rng.range(0.5, 1.5), maxLife: 1.5,
      size: rng.range(2, 4.6), rot: 0,
    });
  }
}

function setPlane(state, values) {
  Object.assign(state.plane, values);
}

function setFire(state, values) {
  Object.assign(state.fire, values);
}

// Mutates the freshly-reset game state into the named scene. Returns true
// when a scene was applied (main.js then freezes time for the shutter).
export function applyShotScene(state, shot, seed = 1) {
  if (!shot) return false;
  const rng = makeRng(seed * 7919 + 13);
  state.rng.reseed(seed * 104729 + 7);
  state.particles.length = 0;
  state.drops.length = 0;
  state.mode = 'playing';
  state.showStatsStrip = shot === 'cover';
  state.time = 12.34;
  state.message = '';
  state.messageUntil = 0;

  if (shot === 'cover') {
    // The whole pitch in one frame: big burning aeroplane foreground,
    // labelled golden gate dead ahead, lake left, harbour right, ridge
    // behind, diving so the twist banner reads AIRFLOW WINNING.
    state.setSortie(0, 'golden');
    state.seconds = 47;
    setPlane(state, {
      x: -180, z: -760, altFt: 1360, headingDeg: 18, pitchDeg: -8,
      bankDeg: 10, speedKt: 126, throttle: 0.78, fuelPct: 81, vsFpm: -1180,
    });
    setFire(state, {
      intensity: 0.7, wingDamagePct: 34, waterLitres: 520,
      scoopsArmed: true, scooping: false, peakIntensity: 0.78,
    });
    state.objectiveIndex = 0;
    state.stats.gatesPassed = 2;
    state.stats.targetsSaved = 1;
    const anchor = wingFireAnchor(640, 470, 10, 0.9);
    smokeTrail(state, rng, 46, anchor.x, anchor.y);
  } else if (shot === 'cockpit') {
    // Instruments lit, harbour ahead, climbing with a full tank while the
    // FIRE lamp earns its keep: the expensive half of the decision.
    state.setSortie(1, 'dusk');
    state.camera = 'cockpit';
    state.seconds = 128;
    setPlane(state, {
      x: 300, z: 180, altFt: 1090, headingDeg: 56, pitchDeg: 5,
      bankDeg: -8, speedKt: 94, throttle: 0.88, fuelPct: 64, vsFpm: 640,
    });
    setFire(state, {
      intensity: 0.74, wingDamagePct: 47, waterLitres: 800,
      scoopsArmed: false, scooping: false, peakIntensity: 0.81,
    });
    state.objectiveIndex = 6; // first drop objective of sortie 2
    state.stats.gatesPassed = 5;
    state.stats.scoopsCompleted = 1;
  } else if (shot === 'scoop') {
    // Skimming Mirror Lake at dawn, scoops biting, spray flying, tank
    // climbing past half: the valley's one petrol station is made of water.
    state.setSortie(0, 'dawn');
    state.seconds = 96;
    setPlane(state, {
      x: -640, z: 150, altFt: 878, headingDeg: 2, pitchDeg: -2,
      bankDeg: -4, speedKt: 94, throttle: 0.84, fuelPct: 72, vsFpm: -60,
    });
    setFire(state, {
      intensity: 0.4, wingDamagePct: 26, waterLitres: 438,
      scoopsArmed: true, scooping: true, peakIntensity: 0.66,
    });
    state.objectiveIndex = 5; // scoop objective
    state.stats.gatesPassed = 5;
    const anchor = wingFireAnchor(640, 470, -4, 0.9);
    smokeTrail(state, rng, 26, anchor.x, anchor.y, 0.8);
    for (let i = 0; i < 64; i++) {
      state.particles.push({
        kind: 'spray',
        x: 640 + rng.range(-230, 230),
        y: 556 + rng.range(-8, 80),
        vx: rng.range(-70, 70), vy: rng.range(40, 150),
        life: rng.range(0.4, 1.1), maxLife: 1.1,
        size: rng.range(7, 16), rot: 0,
      });
    }
  } else if (shot === 'landing') {
    // Short final for Strip 36, fire nearly out, wing scarred at 52%:
    // the landing the whole sortie has been buying.
    state.setSortie(3, 'golden');
    state.seconds = 264;
    setPlane(state, {
      x: 120, z: -1620, altFt: 960, headingDeg: 0, pitchDeg: -4,
      bankDeg: 3, speedKt: 88, throttle: 0.34, fuelPct: 23, vsFpm: -420,
    });
    setFire(state, {
      intensity: 0.16, wingDamagePct: 52, waterLitres: 0,
      scoopsArmed: false, scooping: false, peakIntensity: 0.83,
    });
    state.objectiveIndex = state.objectives.length - 1;
    state.stats.gatesPassed = 4;
    state.stats.targetsSaved = 2;
    state.stats.scoopsCompleted = 2;
    const anchor = wingFireAnchor(640, 470, 3, 0.9);
    smokeTrail(state, rng, 18, anchor.x, anchor.y, 0.7);
  }
  state.refreshScore();
  return true;
}
