// render-valley.js — Emberwind Valley, drawn as a place you can read.
// One job: sky, layered ridges, patchwork fields in true perspective, the
// lake, the harbour town, pine forest, runway, golden gates and burning
// targets, all projected from the same world coordinates the physics
// flies through. What you see is where things are: dive at the lake you
// see and you scoop the lake that is there.

import { clamp, hash2, lerp } from './rng-seeded.js';
import { terrainHeightFt } from './terrain-world.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
const FT_PER_M = 3.28084;

// Build the camera for one frame. project() maps a world point to screen
// space; scale is pixels per metre at that depth, so every object sizes
// itself honestly. Points behind the camera return null.
export function makeProjector(plane, width = VIEW_W, height = VIEW_H) {
  const hRad = plane.headingDeg * Math.PI / 180;
  const sinH = Math.sin(hRad);
  const cosH = Math.cos(hRad);
  const horizonY = height * 0.455 + plane.pitchDeg * 5.4;
  const planeAltM = plane.altFt / FT_PER_M;
  const focal = 780;
  function project(x, z, altFt) {
    const dx = x - plane.x;
    const dz = z - plane.z;
    const forward = dx * sinH + dz * cosH;
    const right = dx * cosH - dz * sinH;
    if (forward < 14) return null;
    const scale = focal / forward;
    return {
      x: width / 2 + right * scale,
      y: horizonY + (planeAltM - altFt / FT_PER_M) * scale,
      scale,
      forward,
      right,
    };
  }
  return { project, horizonY, width, height, focal };
}

function poly(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
}

// --- sky -----------------------------------------------------------------
export function drawSky(ctx, weather, plane, time) {
  const { width: W, height: H } = { width: VIEW_W, height: VIEW_H };
  const horizonY = H * 0.455 + plane.pitchDeg * 5.4;
  const grad = ctx.createLinearGradient(0, 0, 0, Math.max(80, horizonY + 190));
  grad.addColorStop(0, weather.skyTop);
  grad.addColorStop(0.55, weather.skyMid);
  grad.addColorStop(1, weather.skyLow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  if (weather.stars) {
    for (let i = 0; i < 150; i++) {
      const sx = hash2(i, 31, 5) * W;
      const sy = hash2(i, 47, 9) * horizonY * 0.92;
      const tw = 0.45 + 0.55 * Math.abs(Math.sin(time * 1.7 + i * 1.3));
      ctx.fillStyle = `rgba(235,240,255,${(0.75 * tw).toFixed(3)})`;
      const r = hash2(i, 3, 2) > 0.9 ? 2 : 1.2;
      ctx.fillRect(sx, sy, r, r);
    }
  }

  // Sun (or moon) rides a fixed bearing, so turning toward it is real.
  const sunBearing = 285;
  let rel = ((sunBearing - plane.headingDeg + 540) % 360) - 180;
  const sunX = W / 2 + rel * 7.2;
  const sunY = horizonY - 60 - weather.sunAngle * 300;
  if (sunX > -180 && sunX < W + 180) {
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 210);
    glow.addColorStop(0, weather.sun);
    glow.addColorStop(0.18, weather.dark > 0.5 ? 'rgba(220,228,245,0.35)' : 'rgba(255,226,160,0.55)');
    glow.addColorStop(1, 'rgba(255,226,160,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - 220, sunY - 220, 440, 440);
    ctx.fillStyle = weather.sun;
    ctx.beginPath();
    ctx.arc(sunX, sunY, weather.dark > 0.5 ? 24 : 34, 0, Math.PI * 2);
    ctx.fill();
    if (weather.dark > 0.5) {
      ctx.fillStyle = weather.skyTop;
      ctx.beginPath();
      ctx.arc(sunX + 11, sunY - 6, 20, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawCloudLayer(ctx, weather, plane, time, 0.16, 0.52, 26, 1.0);
  drawCloudLayer(ctx, weather, plane, time, 0.3, 0.34, 40, 1.55);
}

function drawCloudLayer(ctx, weather, plane, time, parallax, baseFrac, count, sizeMul) {
  const W = VIEW_W;
  const horizonY = VIEW_H * 0.455 + plane.pitchDeg * 5.4;
  const drift = time * (2 + weather.windKt * 0.55);
  for (let i = 0; i < count; i++) {
    const seedX = hash2(i, Math.round(parallax * 100), 21) * 2600;
    const headingShift = plane.headingDeg * 9 * parallax;
    let cx = ((seedX - headingShift + drift * parallax) % 2600 + 2600) % 2600 - 660;
    const cy = horizonY * baseFrac + hash2(i, 8, 4) * horizonY * 0.42 - 30;
    const w = (90 + hash2(i, 5, 6) * 190) * sizeMul;
    const h = w * 0.26;
    ctx.fillStyle = weather.cloudShade;
    cloudPuff(ctx, cx, cy + h * 0.34, w, h);
    ctx.fillStyle = weather.cloud;
    cloudPuff(ctx, cx, cy, w, h);
  }
}

function cloudPuff(ctx, cx, cy, w, h) {
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.5, h * 0.52, 0, 0, Math.PI * 2);
  ctx.ellipse(cx - w * 0.3, cy + h * 0.14, w * 0.32, h * 0.4, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + w * 0.31, cy + h * 0.1, w * 0.34, h * 0.44, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + w * 0.05, cy - h * 0.34, w * 0.3, h * 0.46, 0, 0, Math.PI * 2);
  ctx.fill();
}

// --- ridge mountains: three parallax silhouettes with snow teeth --------
export function drawRidges(ctx, weather, plane) {
  const horizonY = VIEW_H * 0.455 + plane.pitchDeg * 5.4;
  const layers = [
    { color: weather.ridgeFar, amp: 150, base: 26, par: 3.1, snow: true },
    { color: weather.ridgeMid, amp: 118, base: 12, par: 5.2, snow: true },
    { color: weather.ridgeNear, amp: 82, base: -4, par: 8.4, snow: false },
  ];
  for (const layer of layers) {
    const shift = plane.headingDeg * layer.par;
    ctx.fillStyle = layer.color;
    ctx.beginPath();
    ctx.moveTo(-40, horizonY + 60);
    const peaks = [];
    for (let sx = -40; sx <= VIEW_W + 40; sx += 46) {
      const worldSeg = Math.floor((sx + shift) / 46);
      const peak = hash2(worldSeg, Math.round(layer.par * 10), 13);
      const peak2 = hash2(worldSeg + 1, Math.round(layer.par * 10), 13);
      const frac = ((sx + shift) % 46) / 46;
      const hgt = lerp(peak, peak2, frac) * layer.amp + layer.base;
      const y = horizonY + 34 - hgt;
      peaks.push({ x: sx, y, hgt });
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(VIEW_W + 40, horizonY + 60);
    ctx.closePath();
    ctx.fill();
    if (layer.snow) {
      ctx.fillStyle = weather.dark > 0.5 ? 'rgba(200,212,235,0.75)' : 'rgba(248,250,252,0.92)';
      for (const p of peaks) {
        if (p.hgt < layer.amp * 0.72) continue;
        ctx.beginPath();
        ctx.moveTo(p.x - 17, p.y + 17);
        ctx.lineTo(p.x, p.y);
        ctx.lineTo(p.x + 17, p.y + 17);
        ctx.lineTo(p.x + 6, p.y + 12);
        ctx.lineTo(p.x, p.y + 19);
        ctx.lineTo(p.x - 7, p.y + 11);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

// --- ground: patchwork fields in perspective ------------------------------
export function drawFields(ctx, weather, plane, projector) {
  const step = 230;
  const range = 2650;
  const x0 = Math.floor((plane.x - range) / step) * step;
  const z0 = Math.floor((plane.z - range) / step) * step;
  const palette = [weather.fieldA, weather.fieldB, weather.fieldC, weather.fieldB];
  // Far rows first so near fields overlap honestly.
  const cells = [];
  for (let gx = x0; gx < plane.x + range; gx += step) {
    for (let gz = z0; gz < plane.z + range; gz += step) {
      const cx = gx + step / 2;
      const cz = gz + step / 2;
      const d = Math.hypot(cx - plane.x, cz - plane.z);
      if (d > range) continue;
      cells.push({ gx, gz, d });
    }
  }
  cells.sort((a, b) => b.d - a.d);
  for (const cell of cells) {
    const corners = [
      [cell.gx, cell.gz], [cell.gx + step, cell.gz],
      [cell.gx + step, cell.gz + step], [cell.gx, cell.gz + step],
    ].map(([x, z]) => projector.project(x, z, terrainHeightFt(x, z)));
    if (corners.some((c) => !c)) continue;
    if (corners.every((c) => c.y < -80 || c.x < -160 || c.x > VIEW_W + 160)) continue;
    const h = hash2(cell.gx / step, cell.gz / step, 17);
    ctx.fillStyle = palette[Math.floor(h * palette.length) % palette.length];
    poly(ctx, corners);
    ctx.fill();
    if (cell.d < 1500) {
      ctx.strokeStyle = 'rgba(38,64,34,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Crop rows on the nearer fields: the detail that sells altitude.
      if (cell.d < 900 && h > 0.55) {
        ctx.strokeStyle = 'rgba(255,246,200,0.16)';
        for (let r = 1; r < 5; r++) {
          const t = r / 5;
          const a = {
            x: lerp(corners[0].x, corners[3].x, t),
            y: lerp(corners[0].y, corners[3].y, t),
          };
          const b = {
            x: lerp(corners[1].x, corners[2].x, t),
            y: lerp(corners[1].y, corners[2].y, t),
          };
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
  }
}

// --- lake ------------------------------------------------------------------
export function drawLake(ctx, weather, world, plane, projector, time) {
  const lake = world.valley.lake;
  const pts = [];
  let clipped = false;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const wobble = 1 + Math.sin(a * 3 + 1.2) * 0.07;
    const p = projector.project(
      lake.x + Math.sin(a) * lake.radiusM * wobble,
      lake.z + Math.cos(a) * lake.radiusM * wobble,
      world.valley.floorFt - 12,
    );
    if (!p) { clipped = true; continue; }
    pts.push(p);
  }
  const planeOverLake = Math.hypot(plane.x - lake.x, plane.z - lake.z) < lake.radiusM * 1.18;
  if (clipped && planeOverLake) {
    // Skimming the lake itself: part of the shore is behind the camera, so
    // the water fills the lower frame as a wide ellipse instead of
    // vanishing at the exact moment of the scoop. The ellipse is anchored
    // low: far shore near the horizon, near shore below the frame.
    const projected = projector.project(lake.x, lake.z, world.valley.floorFt - 12)
      || { x: VIEW_W / 2, y: VIEW_H * 0.78, scale: 2 };
    const centre = { x: projected.x, y: Math.max(projected.y, VIEW_H * 0.76) };
    const rx = clamp(lake.radiusM * projected.scale, 460, 1020);
    const ry = Math.min(rx * 0.3, 232);
    ctx.fillStyle = '#c9b183';
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y + 8, rx * 1.04, ry * 1.12, 0, 0, Math.PI * 2);
    ctx.fill();
    const grad = ctx.createLinearGradient(0, centre.y - ry, 0, centre.y + ry);
    grad.addColorStop(0, weather.lakeGlint);
    grad.addColorStop(0.3, weather.lake);
    grad.addColorStop(1, weather.lake);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = weather.lakeGlint;
    ctx.globalAlpha = 0.6;
    for (let i = 0; i < 34; i++) {
      const gx = centre.x + (hash2(i, 71, 3) - 0.5) * rx * 1.7;
      const gy = centre.y + (hash2(i, 73, 5) - 0.5) * ry * 1.6;
      const w = 18 + hash2(i, 79, 7) * 54 * (0.6 + 0.4 * Math.sin(time * 2.4 + i));
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(gx - w / 2, gy);
      ctx.lineTo(gx + w / 2, gy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    return;
  }
  if (pts.length < 8) return; // lake behind the camera: nothing to draw
  // Sandy shore first, water inside it.
  ctx.fillStyle = '#c9b183';
  poly(ctx, pts.map((p) => ({
    x: VIEW_W / 2 + (p.x - VIEW_W / 2) * 1.045,
    y: p.y + 3,
  })));
  ctx.fill();
  const centre = projector.project(lake.x, lake.z, world.valley.floorFt - 12)
    || { x: VIEW_W / 2, y: VIEW_H * 0.7, scale: 1 };
  const grad = ctx.createLinearGradient(0, centre.y - 160, 0, centre.y + 200);
  grad.addColorStop(0, weather.lakeGlint);
  grad.addColorStop(0.25, weather.lake);
  grad.addColorStop(1, weather.lake);
  ctx.fillStyle = grad;
  poly(ctx, pts);
  ctx.fill();
  // Sun glints: short bright dashes that shimmer with time.
  ctx.strokeStyle = weather.lakeGlint;
  ctx.globalAlpha = 0.65;
  for (let i = 0; i < 42; i++) {
    const a = hash2(i, 61, 3) * Math.PI * 2;
    const r = Math.sqrt(hash2(i, 67, 5)) * lake.radiusM * 0.86;
    const p = projector.project(
      lake.x + Math.sin(a) * r, lake.z + Math.cos(a) * r,
      world.valley.floorFt - 11,
    );
    if (!p || p.y > VIEW_H) continue;
    const w = clamp(p.scale * 26, 3, 60) * (0.6 + 0.4 * Math.sin(time * 2.4 + i * 2.1));
    ctx.lineWidth = clamp(p.scale * 1.6, 1, 3.4);
    ctx.beginPath();
    ctx.moveTo(p.x - w / 2, p.y);
    ctx.lineTo(p.x + w / 2, p.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// --- runway ------------------------------------------------------------------
export function drawRunway(ctx, weather, world, projector) {
  const rwy = world.valley.runway;
  const hl = rwy.lengthM / 2;
  const hw = rwy.widthM / 2;
  const corners = [
    [rwy.x - hw, rwy.z - hl], [rwy.x + hw, rwy.z - hl],
    [rwy.x + hw, rwy.z + hl], [rwy.x - hw, rwy.z + hl],
  ].map(([x, z]) => projector.project(x, z, world.valley.floorFt + 2));
  if (corners.some((c) => !c)) return;
  ctx.fillStyle = '#3c4148';
  poly(ctx, corners);
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,240,235,0.85)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Threshold piano keys at both ends.
  ctx.fillStyle = 'rgba(245,245,240,0.92)';
  for (const endT of [0.02, 0.93]) {
    for (let i = 0; i < 6; i++) {
      const t = 0.08 + i * 0.155;
      const a = {
        x: lerp(lerp(corners[0].x, corners[1].x, t), lerp(corners[3].x, corners[2].x, t), endT),
        y: lerp(lerp(corners[0].y, corners[1].y, t), lerp(corners[3].y, corners[2].y, t), endT),
      };
      const b = {
        x: lerp(lerp(corners[0].x, corners[1].x, t), lerp(corners[3].x, corners[2].x, t), endT + 0.045),
        y: lerp(lerp(corners[0].y, corners[1].y, t), lerp(corners[3].y, corners[2].y, t), endT + 0.045),
      };
      ctx.lineWidth = clamp(Math.abs(b.y - a.y) * 0.24, 1.5, 7);
      ctx.strokeStyle = 'rgba(245,245,240,0.92)';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  // Centreline dashes.
  ctx.strokeStyle = 'rgba(255,214,90,0.95)';
  for (let i = 0; i < 9; i++) {
    const t0 = 0.1 + i * 0.09;
    const a = {
      x: lerp(lerp(corners[0].x, corners[1].x, 0.5), lerp(corners[3].x, corners[2].x, 0.5), t0),
      y: lerp(lerp(corners[0].y, corners[1].y, 0.5), lerp(corners[3].y, corners[2].y, 0.5), t0),
    };
    const b = {
      x: lerp(lerp(corners[0].x, corners[1].x, 0.5), lerp(corners[3].x, corners[2].x, 0.5), t0 + 0.045),
      y: lerp(lerp(corners[0].y, corners[1].y, 0.5), lerp(corners[3].y, corners[2].y, 0.5), t0 + 0.045),
    };
    ctx.lineWidth = clamp(Math.abs(b.y - a.y) * 0.16, 1.2, 5);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // Edge lights, lit harder as the light dies.
  const lightAlpha = 0.35 + weather.dark * 0.65;
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    for (const side of [0, 1]) {
      const p = {
        x: lerp(corners[side].x, corners[3 - side].x, t),
        y: lerp(corners[side].y, corners[3 - side].y, t),
      };
      ctx.fillStyle = `rgba(255,196,80,${lightAlpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(90 / (1 + t * 6), 1.4, 3.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// --- town, forest, boats, gates, fires: one sorted pass ---------------------
export function drawWorldObjects(ctx, weather, world, plane, projector, time, objective) {
  const items = [];
  for (const tree of world.trees) {
    const p = projector.project(tree.x, tree.z, terrainHeightFt(tree.x, tree.z));
    if (p && p.forward < weather.visibilityM) items.push({ kind: 'tree', p, tree });
  }
  for (const boat of world.boats) {
    const p = projector.project(boat.x, boat.z, world.valley.floorFt + 4);
    if (p && p.forward < weather.visibilityM) items.push({ kind: 'boat', p, boat });
  }
  for (const target of world.targets) {
    const p = projector.project(target.x, target.z, terrainHeightFt(target.x, target.z));
    if (p && p.forward < weather.visibilityM) items.push({ kind: 'target', p, target });
  }
  items.sort((a, b) => b.p.forward - a.p.forward);
  for (const item of items) {
    if (item.kind === 'tree') drawTree(ctx, weather, item.p, item.tree);
    else if (item.kind === 'boat') drawBoat(ctx, weather, item.p, item.boat, time);
    else drawTarget(ctx, weather, item.p, item.target, time);
  }
  // Gates after the town so a ring is never hidden by a roof.
  const gates = world.gates
    .map((gate) => ({ gate, p: projector.project(gate.x, gate.z, gate.altFt) }))
    .filter((g) => g.p && g.p.forward < weather.visibilityM + 900)
    .sort((a, b) => b.p.forward - a.p.forward);
  for (const { gate, p } of gates) {
    const isObjective = objective && objective.kind === 'gate' && objective.gateId === gate.id;
    drawGate(ctx, p, gate, time, isObjective);
  }
}

function drawTree(ctx, weather, p, tree) {
  const h = clamp(tree.hM * p.scale, 2, 120);
  if (h < 3 || p.y < -40 || p.y > VIEW_H + 60) return;
  const w = h * 0.42;
  const shade = 0.82 + tree.tint * 0.36;
  ctx.fillStyle = weather.forest;
  ctx.globalAlpha = clamp(shade, 0.6, 1);
  for (let layer = 0; layer < 3; layer++) {
    const ly = p.y - h * (layer * 0.3);
    const lw = w * (1 - layer * 0.26);
    ctx.beginPath();
    ctx.moveTo(p.x - lw / 2, ly);
    ctx.lineTo(p.x, ly - h * 0.52);
    ctx.lineTo(p.x + lw / 2, ly);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (h > 26) {
    ctx.fillStyle = '#5a4030';
    ctx.fillRect(p.x - h * 0.03, p.y - h * 0.12, h * 0.06, h * 0.12);
  }
}

function drawBoat(ctx, weather, p, boat, time) {
  const s = p.scale;
  const w = clamp(30 * s, 3, 90);
  if (w < 4 || p.y > VIEW_H + 30) return;
  const bob = Math.sin(time * 1.3 + boat.x * 0.01) * clamp(s * 1.2, 0, 3);
  ctx.fillStyle = boat.hull;
  ctx.beginPath();
  ctx.moveTo(p.x - w / 2, p.y + bob);
  ctx.lineTo(p.x + w / 2, p.y + bob);
  ctx.lineTo(p.x + w * 0.34, p.y + w * 0.2 + bob);
  ctx.lineTo(p.x - w * 0.34, p.y + w * 0.2 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#4a3a2c';
  ctx.lineWidth = clamp(s * 1.4, 1, 3);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y + bob);
  ctx.lineTo(p.x, p.y - boat.mastM * s + bob);
  ctx.stroke();
  if (w > 22) {
    ctx.fillStyle = weather.dark > 0.4 ? 'rgba(230,232,238,0.85)' : 'rgba(252,250,242,0.95)';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - boat.mastM * s + bob);
    ctx.lineTo(p.x, p.y - w * 0.12 + bob);
    ctx.lineTo(p.x + w * 0.42, p.y - w * 0.12 + bob);
    ctx.closePath();
    ctx.fill();
  }
}

function drawTarget(ctx, weather, p, target, time) {
  const s = p.scale;
  const w = clamp(target.wM * s, 2, 260);
  const h = clamp(target.hM * s, 2, 170);
  if (w < 3 || p.y < -80 || p.y > VIEW_H + 90) return;
  const x = p.x - w / 2;
  const y = p.y - h;
  // Side face first (the 3D-ish offset), then the front, then the roof.
  const depth = w * 0.34;
  ctx.fillStyle = shadeColor(target.wall, 0.78);
  ctx.beginPath();
  ctx.moveTo(x + w, y);
  ctx.lineTo(x + w + depth, y - depth * 0.42);
  ctx.lineTo(x + w + depth, p.y - depth * 0.42);
  ctx.lineTo(x + w, p.y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = target.extinguished ? shadeColor(target.wall, 0.62) : target.wall;
  ctx.fillRect(x, y, w, h);
  // Roof prism.
  ctx.fillStyle = target.burning ? shadeColor(target.roof, 0.7) : target.roof;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.06, y);
  ctx.lineTo(x + w / 2, y - h * 0.52);
  ctx.lineTo(x + w * 1.06, y);
  ctx.lineTo(x + w + depth, y - depth * 0.42);
  ctx.lineTo(x + w / 2 + depth, y - h * 0.52 - depth * 0.42);
  ctx.lineTo(x - w * 0.06 + depth, y - depth * 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,28,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Windows: lit as the light dies, dark once the fire has taken the house.
  if (w > 26) {
    const cols = Math.max(2, Math.floor(w / 26));
    const rows = Math.max(1, Math.floor(h / 30));
    for (let cx = 0; cx < cols; cx++) {
      for (let ry = 0; ry < rows; ry++) {
        const lit = weather.dark > 0.18 && hash2(cx, ry, Math.floor(target.x)) > 0.35;
        ctx.fillStyle = target.burning ? '#ff9a3c'
          : lit ? '#ffd98a' : 'rgba(52,72,92,0.85)';
        ctx.fillRect(
          x + w * 0.14 + cx * (w * 0.72 / cols),
          y + h * 0.2 + ry * (h * 0.62 / rows),
          Math.max(2, w * 0.11), Math.max(2, h * 0.16),
        );
      }
    }
  }
  if (target.burning) drawBuildingFire(ctx, p, target, time, w, h);
  if (target.extinguished && w > 30) {
    // Steam wisps: proof of a job done, readable from the air.
    ctx.fillStyle = 'rgba(235,240,244,0.5)';
    for (let i = 0; i < 4; i++) {
      const rise = ((time * 14 + i * 17) % 52);
      ctx.beginPath();
      ctx.ellipse(
        p.x + Math.sin(time * 1.6 + i * 2.2) * w * 0.16,
        y - h * 0.5 - rise * clamp(s, 0.4, 1.6),
        w * 0.16 + rise * 0.24, w * 0.09 + rise * 0.12, 0, 0, Math.PI * 2,
      );
      ctx.fill();
    }
  }
}

function drawBuildingFire(ctx, p, target, time, w, h) {
  const s = clamp(p.scale, 0.15, 3);
  // Smoke column: the beacon you steer by from across the valley.
  for (let i = 0; i < 9; i++) {
    const rise = ((time * 26 + i * 34) % 300);
    const sway = Math.sin(time * 0.9 + i * 1.4 + target.x * 0.01) * (10 + rise * 0.12);
    const r = (11 + rise * 0.13) * s * target.fireSize;
    ctx.fillStyle = `rgba(52,48,52,${(0.3 - rise / 300 * 0.2).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(p.x + sway * s, p.y - h - rise * s, r, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Flames through the roof, flicker from a hash so no two houses agree.
  for (let i = 0; i < 7; i++) {
    const fx = p.x - w * 0.36 + (i / 6) * w * 0.72;
    const flick = 0.7 + 0.5 * Math.abs(Math.sin(time * 9 + i * 2.7 + target.z));
    const fh = h * (0.55 + hash2(i, 3, Math.floor(target.x)) * 0.6) * flick * target.fireSize;
    const fw = Math.max(3, w * 0.13);
    const grad = ctx.createLinearGradient(0, p.y - h * 0.4, 0, p.y - h * 0.4 - fh);
    grad.addColorStop(0, 'rgba(255,120,30,0.95)');
    grad.addColorStop(0.55, 'rgba(255,178,44,0.92)');
    grad.addColorStop(1, 'rgba(255,226,120,0.85)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(fx - fw / 2, p.y - h * 0.38);
    ctx.quadraticCurveTo(fx - fw * 0.2, p.y - h * 0.38 - fh * 0.6, fx + Math.sin(time * 7 + i) * fw * 0.3, p.y - h * 0.38 - fh);
    ctx.quadraticCurveTo(fx + fw * 0.25, p.y - h * 0.38 - fh * 0.55, fx + fw / 2, p.y - h * 0.38);
    ctx.closePath();
    ctx.fill();
  }
  // Ember glow on the ground around it.
  const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, w * 1.5);
  glow.addColorStop(0, 'rgba(255,140,40,0.4)');
  glow.addColorStop(1, 'rgba(255,140,40,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(p.x - w * 1.5, p.y - w * 1.5, w * 3, w * 3);
}

function drawGate(ctx, p, gate, time, isObjective) {
  const r = clamp(gate.radiusM * p.scale, 4, 340);
  if (p.x < -r - 60 || p.x > VIEW_W + r + 60 || p.y < -r - 80 || p.y > VIEW_H + r) return;
  const pulse = isObjective ? 1 + Math.sin(time * 4.2) * 0.045 : 1;
  const rr = r * pulse;
  // Halo, then the ring, then a bright core line: readable at any size.
  ctx.strokeStyle = gate.passed ? 'rgba(110,220,150,0.3)'
    : isObjective ? 'rgba(255,196,64,0.45)' : 'rgba(255,196,64,0.1)';
  ctx.lineWidth = clamp(rr * 0.16, 3, 26);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, rr, rr * 0.94, 0, 0, Math.PI * 2);
  ctx.stroke();
  const grad = ctx.createLinearGradient(p.x - rr, p.y - rr, p.x + rr, p.y + rr);
  if (gate.passed) {
    grad.addColorStop(0, '#7fe0a4');
    grad.addColorStop(1, '#3fae6e');
  } else {
    grad.addColorStop(0, '#ffe08a');
    grad.addColorStop(0.5, '#ffb52e');
    grad.addColorStop(1, '#ff8a2a');
  }
  ctx.strokeStyle = grad;
  ctx.globalAlpha = isObjective || gate.passed ? 1 : 0.55;
  ctx.lineWidth = clamp(rr * (isObjective ? 0.085 : 0.05), 2, 15);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, rr, rr * 0.94, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // Chevrons marching around the ring toward the opening.
  ctx.fillStyle = gate.passed ? '#b8f2cc' : '#fff0bc';
  const chevrons = isObjective && rr > 34 ? 8 : 0;
  for (let i = 0; i < chevrons; i++) {
    const a = (i / chevrons) * Math.PI * 2 + time * (isObjective ? 0.9 : 0.35);
    const cx = p.x + Math.cos(a) * rr;
    const cy = p.y + Math.sin(a) * rr * 0.94;
    const cs = clamp(rr * 0.09, 3, 13);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -cs);
    ctx.lineTo(cs * 0.8, cs * 0.7);
    ctx.lineTo(-cs * 0.8, cs * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // Label plate: the objective gate always names itself; others when near.
  if ((isObjective || rr > 155) && !gate.passed) {
    const label = gate.label;
    ctx.font = `800 ${clamp(rr * 0.24, 13, 30)}px system-ui, sans-serif`;
    const tw = ctx.measureText(label).width;
    const lx = p.x - tw / 2 - 12;
    const ly = p.y - rr * 0.94 - clamp(rr * 0.34, 24, 48);
    ctx.fillStyle = 'rgba(24,16,8,0.82)';
    roundRect(ctx, lx, ly, tw + 24, clamp(rr * 0.32, 24, 42), 8);
    ctx.fill();
    ctx.strokeStyle = '#ffb52e';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffd98a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, p.x, ly + clamp(rr * 0.16, 12, 21) + 1);
  }
  if (gate.passed && rr > 30) {
    ctx.fillStyle = 'rgba(20,60,36,0.85)';
    ctx.font = `800 ${clamp(rr * 0.3, 14, 30)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✓', p.x, p.y);
  }
}

// Objective beam: a pillar of light over the current target so the eye
// finds the job before the HUD arrow is even read.
export function drawObjectiveBeam(ctx, projector, point, time, colour = '255,196,64') {
  if (!point) return;
  const base = projector.project(point.x, point.z, point.altFt - 240);
  const top = projector.project(point.x, point.z, point.altFt + 620);
  if (!base || !top) return;
  const w = clamp(base.scale * 34, 6, 90);
  const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
  grad.addColorStop(0, `rgba(${colour},0)`);
  grad.addColorStop(0.7, `rgba(${colour},0.28)`);
  grad.addColorStop(1, `rgba(${colour},0.5)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(base.x - w / 2, base.y);
  ctx.lineTo(top.x - w * 0.16, top.y);
  ctx.lineTo(top.x + w * 0.16, top.y);
  ctx.lineTo(base.x + w / 2, base.y);
  ctx.closePath();
  ctx.fill();
  const bob = Math.sin(time * 3.4) * 7;
  ctx.fillStyle = `rgba(${colour},0.95)`;
  ctx.beginPath();
  ctx.moveTo(base.x, base.y - w * 1.15 + bob);
  ctx.lineTo(base.x - w * 0.42, base.y - w * 1.75 + bob);
  ctx.lineTo(base.x + w * 0.42, base.y - w * 1.75 + bob);
  ctx.closePath();
  ctx.fill();
}


// Roads stitch the valley together: lake shore to harbour, harbour to
// strip, strip to forest. Projected polylines, width by depth.
export function drawRoads(ctx, world, projector) {
  const routes = [
    [[-260, 240], [60, 420], [330, 620], [560, 780]],
    [[560, 780], [430, 240], [250, -420], [150, -900]],
    [[120, -980], [-40, -200], [-160, 700], [-240, 1400]],
    [[-620, 420], [-380, 760], [-240, 1200]],
  ];
  for (const route of routes) {
    const pts = route.map(([x, z]) => projector.project(x, z, terrainHeightFt(x, z) + 3));
    if (pts.some((p) => !p)) continue;
    for (const [colour, widthM] of [['rgba(112,92,64,0.75)', 9], ['rgba(196,172,128,0.85)', 6]]) {
      ctx.strokeStyle = colour;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < pts.length - 1; i++) {
        if (pts[i].scale > 2.4 || pts[i + 1].scale > 2.4) continue;
        ctx.lineWidth = clamp(((pts[i].scale + pts[i + 1].scale) / 2) * widthM, 1.2, 15);
        ctx.beginPath();
        ctx.moveTo(pts[i].x, pts[i].y);
        ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
        ctx.stroke();
      }
    }
  }
}

export function drawFogAndVignette(ctx, weather, plane) {
  const horizonY = VIEW_H * 0.455 + plane.pitchDeg * 5.4;
  const fog = ctx.createLinearGradient(0, horizonY - 130, 0, horizonY + 230);
  fog.addColorStop(0, 'rgba(0,0,0,0)');
  fog.addColorStop(0.5, weather.fog);
  fog.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, horizonY - 130, VIEW_W, 360);
  const vig = ctx.createRadialGradient(
    VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.52, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.98,
  );
  vig.addColorStop(0, 'rgba(8,10,18,0)');
  vig.addColorStop(1, 'rgba(8,10,18,0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

// Multiply a #rrggbb colour by a factor, for side faces and shading.
export function shadeColor(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * factor), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * factor), 0, 255);
  const b = clamp(Math.round((n & 255) * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
}
