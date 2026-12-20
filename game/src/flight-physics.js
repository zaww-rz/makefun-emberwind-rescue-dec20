// flight-physics.js — the aeroplane itself.
// One job: turn pilot input (throttle, pitch, bank) into motion with lift,
// stall, bank-to-turn, fuel burn and a landing verdict. Pure functions over
// a plain state object, so test.mjs flies the same code the browser flies.
// Units: position metres (x east, z north), altitude feet, speed knots,
// angles degrees. Conversions live here and nowhere else.

import { clamp, damp, wrapDegrees, headingDelta } from './rng-seeded.js';

export const STALL_KT = 62;          // wing stops flying below this
export const WARN_KT = 74;           // stall horn territory
export const MAX_KT = 168;           // redline, drag wins above it
export const CRUISE_KT = 112;
export const FT_PER_M = 3.28084;
export const KT_TO_MS = 0.514444;
export const G = 9.81;

export function createPlane(overrides = {}) {
  return {
    x: 0, z: -1500,               // south of the valley, runway ahead
    altFt: 1450,
    headingDeg: 0,
    pitchDeg: 0,
    bankDeg: 0,
    speedKt: 104,
    throttle: 0.62,
    fuelPct: 100,
    vsFpm: 0,                     // vertical speed, feet per minute
    gLoad: 1,
    stalled: false,
    onGround: false,
    crashed: false,
    landed: false,
    landingVerdict: null,         // 'greased' | 'firm' | 'crash'
    touchdownSinkFpm: 0,
    ...overrides,
  };
}

// How much lift the wing still makes: full above the stall, fading under
// it, and eaten away by fire damage on the right wing (0..100 percent).
export function liftFactor(speedKt, wingDamagePct = 0) {
  const speedPart = clamp((speedKt - 38) / (STALL_KT - 38), 0, 1);
  const damagePart = 1 - clamp(wingDamagePct, 0, 100) / 100 * 0.45;
  return speedPart * damagePart;
}

export function isStalled(speedKt, wingDamagePct = 0) {
  // A burned wing stalls faster: the twist reaches into the envelope.
  const effectiveStall = STALL_KT + clamp(wingDamagePct, 0, 100) * 0.16;
  return speedKt < effectiveStall;
}

export function stallSpeedKt(wingDamagePct = 0) {
  return STALL_KT + clamp(wingDamagePct, 0, 100) * 0.16;
}

// Turn rate from bank: a coordinated turn, omega = g * tan(bank) / v.
// Slow and steep turns fast; fast and shallow barely turns. That trade is
// the whole game when the next gate is behind you and the wing is burning.
export function turnRateDegPerSec(bankDeg, speedKt) {
  const v = Math.max(20, speedKt * KT_TO_MS);
  const omega = G * Math.tan(clamp(bankDeg, -70, 70) * Math.PI / 180) / v;
  return omega * 180 / Math.PI;
}

// One fixed step. input: {throttleDelta, pitchInput, bankInput,
// mousePitch, mouseBank, scooping} each -1..1 where relevant.
// env: {groundFt, wingDamagePct, waterLitres, windKt, gustDeg}
export function stepPlane(plane, input, dt, env = {}) {
  if (plane.crashed || plane.landed) return plane;
  const damage = env.wingDamagePct ?? 0;
  const water = env.waterLitres ?? 0;

  // --- throttle: W/S nudge, Shift/Ctrl slam, lever moves at human speed
  plane.throttle = clamp(plane.throttle + (input.throttleDelta ?? 0) * dt, 0, 1);
  if (plane.fuelPct <= 0) plane.throttle = 0;

  // --- attitude: keys push, mouse aims, the airframe answers with lag.
  // A damaged right wing rolls the plane right on its own; the pilot must
  // hold left bank against it. The worse the burn, the stronger the pull.
  const damageRoll = damage * 0.16;
  const targetBank = clamp(
    (input.bankInput ?? 0) * 52 + (input.mouseBank ?? 0) * 46 + damageRoll,
    -68, 68,
  );
  const targetPitch = clamp(
    (input.pitchInput ?? 0) * 17 + (input.mousePitch ?? 0) * 15,
    -26, 19,
  );
  plane.bankDeg = damp(plane.bankDeg, targetBank, 2.6, dt);
  plane.pitchDeg = damp(plane.pitchDeg, targetPitch, 2.2, dt);

  // --- speed: thrust against drag, gravity along the flight path, the
  // weight of 800 litres of lake water, and scoop drag while filling.
  const thrustKt = plane.throttle * 128;
  const dragKt = 34 + Math.pow(Math.max(0, plane.speedKt - 88) / 46, 2) * 62
    + Math.abs(plane.bankDeg) * 0.16
    + water / 800 * 9
    + (input.scooping ? 26 : 0);
  const gravityKt = -Math.sin(plane.pitchDeg * Math.PI / 180) * 118;
  const accelKtPerSec = (thrustKt - dragKt + gravityKt) * 0.14;
  plane.speedKt = clamp(plane.speedKt + accelKtPerSec * dt, 0, MAX_KT + 26);

  // --- heading from bank, position from heading and speed
  plane.headingDeg = wrapDegrees(
    plane.headingDeg + turnRateDegPerSec(plane.bankDeg, plane.speedKt) * dt,
  );
  const speedMs = plane.speedKt * KT_TO_MS;
  const headingRad = plane.headingDeg * Math.PI / 180;
  const windMs = (env.windKt ?? 0) * KT_TO_MS;
  const gustRad = ((env.gustDeg ?? 0) * Math.PI / 180);
  plane.x += (Math.sin(headingRad) * speedMs + Math.sin(gustRad) * windMs) * dt;
  plane.z += (Math.cos(headingRad) * speedMs + Math.cos(gustRad) * windMs) * dt;

  // --- vertical: flight-path angle makes climb, lift shortfall makes sink.
  // Nose up without speed is not climb, it is a stall arriving early.
  const lift = liftFactor(plane.speedKt, damage);
  plane.stalled = isStalled(plane.speedKt, damage);
  const pathClimbFpm = Math.sin(plane.pitchDeg * Math.PI / 180) * speedMs * FT_PER_M * 60;
  const stallSinkFpm = plane.stalled ? -(620 + (stallSpeedKt(damage) - plane.speedKt) * 46) : 0;
  const bankSinkFpm = -Math.max(0, Math.abs(plane.bankDeg) - 34) * 11;
  const targetVs = pathClimbFpm * (0.35 + 0.65 * lift) + stallSinkFpm + bankSinkFpm;
  plane.vsFpm = damp(plane.vsFpm, targetVs, 1.9, dt);
  plane.altFt += plane.vsFpm / 60 * dt;

  // --- g load for the instrument and the camera shake
  plane.gLoad = damp(
    plane.gLoad,
    1 / Math.max(0.42, Math.cos(plane.bankDeg * Math.PI / 180))
      + Math.max(0, plane.pitchDeg) * 0.012,
    3.2, dt,
  );

  // --- fuel: full throttle drinks, idle sips, empty means glide home
  plane.fuelPct = clamp(plane.fuelPct - (0.16 + plane.throttle * 0.85) * dt, 0, 100);

  // --- ground contact is judged by the caller, who knows the terrain;
  // here we only refuse to tunnel under the floor it reports.
  const groundFt = env.groundFt ?? 0;
  if (plane.altFt <= groundFt) {
    plane.altFt = groundFt;
    plane.onGround = true;
  } else {
    plane.onGround = false;
  }
  return plane;
}

// Judge a touchdown. runway: {x, z, headingDeg, lengthM, widthM} centred.
// Returns {verdict, onRunway, aligned, sinkFpm, speedKt, reasons[]}.
export function judgeLanding(plane, runway) {
  const reasons = [];
  const dx = plane.x - runway.x;
  const dz = plane.z - runway.z;
  const hRad = runway.headingDeg * Math.PI / 180;
  const along = dx * Math.sin(hRad) + dz * Math.cos(hRad);   // metres down strip
  const across = dx * Math.cos(hRad) - dz * Math.sin(hRad);  // metres off centre
  const onRunway = Math.abs(along) <= runway.lengthM / 2
    && Math.abs(across) <= runway.widthM / 2;
  const alignErr = Math.abs(headingDelta(plane.headingDeg, runway.headingDeg));
  const aligned = alignErr <= 28 || alignErr >= 152;
  const sink = plane.vsFpm;
  const bankOk = Math.abs(plane.bankDeg) <= 14;
  const speedOk = plane.speedKt <= 122;

  if (!onRunway) reasons.push('off the strip');
  if (!aligned) reasons.push('not aligned with the strip');
  if (!bankOk) reasons.push('wing down at touchdown');
  if (!speedOk) reasons.push('too fast at touchdown');
  if (sink < -980) reasons.push('arrival, not landing');

  let verdict;
  if (!onRunway || !aligned || !bankOk || sink < -980 || plane.speedKt > 142) {
    verdict = 'crash';
  } else if (sink >= -260 && plane.speedKt <= 104 && Math.abs(across) <= runway.widthM / 4) {
    verdict = 'greased';
  } else {
    verdict = 'firm';
  }
  return {
    verdict, onRunway, aligned, sinkFpm: sink,
    speedKt: plane.speedKt, acrossM: across, alongM: along, reasons,
  };
}

// Apply a judged touchdown to the plane state.
export function applyTouchdown(plane, judgement) {
  plane.touchdownSinkFpm = judgement.sinkFpm;
  plane.landingVerdict = judgement.verdict;
  if (judgement.verdict === 'crash') {
    plane.crashed = true;
  } else {
    plane.landed = true;
  }
  plane.vsFpm = 0;
  return plane;
}

// Altitude above the ground directly below, in feet.
export function aglFt(plane, groundFt) {
  return Math.max(0, plane.altFt - groundFt);
}

// Energy height: altitude plus the altitude your speed could buy. The
// debrief quotes it; good pilots trade one for the other all sortie long.
export function energyHeightFt(plane) {
  const v = plane.speedKt * KT_TO_MS;
  return plane.altFt + (v * v) / (2 * G) * FT_PER_M;
}

// A one-line read of the envelope for HUD warnings, worst first.
export function envelopeWarning(plane, wingDamagePct = 0) {
  if (plane.crashed) return 'CRASHED';
  if (plane.stalled) return 'STALL — NOSE DOWN, ADD POWER';
  if (plane.speedKt < WARN_KT) return 'SLOW — STALL NEAR';
  if (plane.speedKt > MAX_KT) return 'REDLINE — EASE THE DIVE';
  if (plane.fuelPct <= 0) return 'FUEL EMPTY — GLIDE HOME';
  if (plane.fuelPct < 18) return 'FUEL LOW';
  if (wingDamagePct > 72) return 'WING FAILING — LAND NOW';
  return '';
}
