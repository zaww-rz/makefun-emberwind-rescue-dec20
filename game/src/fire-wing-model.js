// fire-wing-model.js — the twist, as arithmetic.
// One job: the right wing is on fire. Climbing slowly feeds the flames;
// diving fast starves them with airflow but spends the altitude that keeps
// you off the terrain. Every sortie is that decision, repeated. This file
// also owns the water tank: scoop the lake, drop on the fires below.
// Pure state transitions, unit-tested headlessly in test.mjs.

import { clamp } from './rng-seeded.js';

export const TANK_LITRES = 800;
export const SCOOP_RATE_LPS = 300;     // litres per second while skimming
export const DROP_MIN_LITRES = 60;     // below this a drop is a mist, no good
export const SCOOP_MAX_AGL_FT = 95;    // scoops bite only this low
export const SCOOP_MIN_KT = 68;
export const SCOOP_MAX_KT = 142;

export function createFireState(overrides = {}) {
  return {
    intensity: 0.42,        // 0 = out, 1 = wing fully involved
    wingDamagePct: 6,       // 0..100, never heals in flight
    waterLitres: 0,
    scoopsArmed: true,
    scooping: false,
    dropsMade: 0,
    litresDropped: 0,
    litresScooped: 0,
    peakIntensity: 0.42,
    secondsDivingToCool: 0,
    secondsClimbingHot: 0,
    ...overrides,
  };
}

// How hard the airflow fights the fire right now. Speed is the weapon and
// the dive is how you buy speed: a fast descent is a fire extinguisher
// pointed at your own wing, paid for in altitude.
export function airflowCooling(speedKt, pitchDeg) {
  const speedPart = clamp((speedKt - 96) / 58, 0, 1.25);
  const divePart = clamp(-pitchDeg / 22, 0, 1.15);
  return speedPart * 0.55 + divePart * 0.75;
}

// How hungrily the fire grows: slow, nose-up flight is a chimney. Climbing
// to safety over the ridge is exactly what the flames want you to do.
export function fireGrowth(speedKt, pitchDeg) {
  const slowPart = clamp((104 - speedKt) / 52, 0, 1.1);
  const climbPart = clamp(pitchDeg / 16, 0, 1.1);
  return 0.012 + slowPart * 0.030 + climbPart * 0.038;
}

// One fixed step of fire + damage. plane needs speedKt and pitchDeg.
// Returns the same state object, mutated, for the hot loop.
export function stepFire(fire, plane, dt) {
  const cooling = airflowCooling(plane.speedKt, plane.pitchDeg);
  const growth = fireGrowth(plane.speedKt, plane.pitchDeg);
  const net = growth - cooling * 0.085;
  fire.intensity = clamp(fire.intensity + net * dt, 0, 1);
  fire.peakIntensity = Math.max(fire.peakIntensity, fire.intensity);

  // Damage is the integral the player cannot undo. A small fire smoulders;
  // a big one eats structure quadratically, so seconds at full blaze cost
  // more than minutes of licking flame. That curve is the pressure.
  const burnRate = Math.pow(fire.intensity, 2) * 1.55
    + (fire.intensity > 0.02 ? 0.05 : 0);
  fire.wingDamagePct = clamp(fire.wingDamagePct + burnRate * dt, 0, 100);

  if (plane.pitchDeg < -7 && plane.speedKt > 104) fire.secondsDivingToCool += dt;
  if (plane.pitchDeg > 6 && fire.intensity > 0.5) fire.secondsClimbingHot += dt;
  return fire;
}

export function fireLabel(intensity) {
  if (intensity <= 0.02) return 'FIRE OUT — WING SCARRED';
  if (intensity < 0.28) return 'FLAMES LICKING THE WING';
  if (intensity < 0.55) return 'WING BURNING — DIVE TO STARVE IT';
  if (intensity < 0.8) return 'WING ABLAZE — DIVE NOW';
  return 'WING FULLY INVOLVED — DIVE OR LOSE IT';
}

export function damageLabel(pct) {
  if (pct < 18) return 'scorched paint';
  if (pct < 40) return 'skin bubbling, slight right roll';
  if (pct < 65) return 'spar exposed, strong right roll';
  if (pct < 88) return 'wing twisting, stall speed rising';
  return 'wing about to fold';
}

// --- the tank ------------------------------------------------------------
// Scooping is a low pass over the lake with the scoops down: fast enough to
// fly, slow enough not to tear the scoops off, low enough to bite water.
export function canScoop(plane, agl, overLake, fire) {
  if (!fire.scoopsArmed) return { ok: false, reason: 'scoops up — press F' };
  if (!overLake) return { ok: false, reason: 'not over the lake' };
  if (agl > SCOOP_MAX_AGL_FT) return { ok: false, reason: 'too high to scoop' };
  if (plane.speedKt < SCOOP_MIN_KT) return { ok: false, reason: 'too slow to scoop' };
  if (plane.speedKt > SCOOP_MAX_KT) return { ok: false, reason: 'too fast — scoops would tear' };
  if (fire.waterLitres >= TANK_LITRES) return { ok: false, reason: 'tank full' };
  return { ok: true, reason: 'scooping' };
}

export function stepScoop(fire, plane, agl, overLake, dt) {
  const check = canScoop(plane, agl, overLake, fire);
  fire.scooping = check.ok;
  if (check.ok) {
    const added = Math.min(TANK_LITRES - fire.waterLitres, SCOOP_RATE_LPS * dt);
    fire.waterLitres += added;
    fire.litresScooped += added;
  }
  return check;
}

// Release the tank. Returns litres released (0 if too little to matter).
export function dropWater(fire) {
  if (fire.waterLitres < DROP_MIN_LITRES) return 0;
  const released = fire.waterLitres;
  fire.waterLitres = 0;
  fire.dropsMade += 1;
  fire.litresDropped += released;
  return released;
}

// Did the drop put the target out? A full tank from a sensible height over
// the flames works; a dribble from the stratosphere is weather, not help.
export function dropEffect(litres, distanceM, altAboveTargetFt) {
  if (litres < DROP_MIN_LITRES) return { extinguished: false, quality: 0, reason: 'too little water' };
  const spreadM = 26 + altAboveTargetFt * 0.055;
  const accuracy = clamp(1 - distanceM / (spreadM * 2.4), 0, 1);
  const volume = clamp(litres / TANK_LITRES, 0, 1);
  const heightPenalty = clamp(1 - Math.max(0, altAboveTargetFt - 620) / 1400, 0.25, 1);
  const quality = accuracy * (0.35 + 0.65 * volume) * heightPenalty;
  return {
    extinguished: quality >= 0.34,
    quality,
    reason: quality >= 0.34 ? 'direct hit' : distanceM > spreadM * 1.6 ? 'missed wide' : 'too thin',
  };
}

// The decision, priced: what one second of diving buys and costs, quoted
// on the HUD so the twist is readable at a glance, not just felt.
export function twistReadout(plane, fire) {
  const cooling = airflowCooling(plane.speedKt, plane.pitchDeg);
  const growth = fireGrowth(plane.speedKt, plane.pitchDeg);
  const netPerSec = growth - cooling * 0.085;
  return {
    cooling,
    growth,
    netPerSec,
    verdict: netPerSec < -0.02 ? 'AIRFLOW WINNING'
      : netPerSec > 0.02 ? 'FIRE WINNING'
        : 'STALEMATE — PICK A SIDE',
  };
}
