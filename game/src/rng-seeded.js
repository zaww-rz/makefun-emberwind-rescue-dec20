// rng-seeded.js — deterministic pseudo-random source.
// One job: give every system (world scatter, particles, weather gusts and
// the screenshot scenes) the same repeatable stream for a given seed, so a
// cover frame rendered today is the cover frame rendered tomorrow. Nothing
// in the game calls Math.random for anything a player can see.

export function makeRng(seed = 1) {
  let state = (seed >>> 0) || 1;
  // xorshift32: tiny, fast, and good enough for scatter and sparks.
  function next() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  }
  return {
    next,
    range(lo, hi) { return lo + next() * (hi - lo); },
    int(lo, hi) { return Math.floor(lo + next() * (hi - lo + 1)); },
    pick(list) { return list[Math.floor(next() * list.length) % list.length]; },
    chance(p) { return next() < p; },
    sign() { return next() < 0.5 ? -1 : 1; },
    reseed(newSeed) { state = (newSeed >>> 0) || 1; },
    get state() { return state; },
  };
}

// Hash a pair of world coordinates into a stable 0..1 value. Terrain detail
// (tree clumps, field tint, roof colour) uses this so detail does not swim
// when the camera moves: the same field always hashes the same way.
export function hash2(x, z, salt = 0) {
  let h = Math.imul(Math.floor(x) | 0, 374761393);
  h = Math.imul(h + Math.floor(z) | 0, 668265263);
  h = Math.imul(h ^ (salt | 0), 2246822519);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489917);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Frame-rate independent smoothing: damp(a, b, rate, dt) moves a toward b
// with the same feel at 30 Hz and 144 Hz.
export function damp(a, b, rate, dt) {
  return lerp(a, b, 1 - Math.exp(-rate * dt));
}

export function wrapDegrees(deg) {
  let d = deg % 360;
  if (d < 0) d += 360;
  return d;
}

// Shortest signed turn from one heading to another, in -180..180.
export function headingDelta(fromDeg, toDeg) {
  let d = wrapDegrees(toDeg - fromDeg);
  if (d > 180) d -= 360;
  return d;
}

export function distance2d(ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  return Math.hypot(dx, dz);
}

// Bearing from A to B in compass degrees (0 = north = +z, 90 = east = +x).
export function bearingTo(ax, az, bx, bz) {
  return wrapDegrees(Math.atan2(bx - ax, bz - az) * 180 / Math.PI);
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function compassLabel(deg) {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return points[Math.round(wrapDegrees(deg) / 45) % 8];
}
