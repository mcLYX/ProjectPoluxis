import { clamp as clampRange } from '../utils/math';
import {
  fitCameraDistance2D,
  projectInto2D,
  type PerspPoint2D,
} from '../shared/perspective2d';

export type DemoKind = 'tap' | 'touch' | 'slide';

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface Projected extends Point3D {
  scale: number;
  alpha: number;
  visible: boolean;
}

export type Projector = (x: number, y: number, z: number) => Projected;

const NOTE_FAR_Z = -7.5;
const NOTE_SPAWN_LIMIT = -8;
const FLOOR_FAR_Z = -14;
const FLOOR_SPAWN_LIMIT = -20;

const NOTE = '#67e8f9';
const NOTE_FILL = 'rgba(103,232,249,0.18)';
const FRAME = 'rgba(255,255,255,0.62)';
const HIT = '#fbbf24';

const clamp = (value: number, min = 0, max = 1) => clampRange(value, min, max);

export function drawFinger(ctx: CanvasRenderingContext2D, x: number, y: number, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.strokeStyle = 'rgba(5,7,11,0.72)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y + 7);
  ctx.lineTo(x, y + 22);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawJudge(
  ctx: CanvasRenderingContext2D,
  type: DemoKind,
  point: Projected,
  size: number,
  alpha: number,
  hitT: number,
): void {
  if (alpha <= 0) return;
  const radius = size * (1 + hitT * 0.9);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = hitT > 0 ? HIT : FRAME;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  if (type === 'tap') {
    ctx.rect(point.x - radius / 2, point.y - radius / 2, radius, radius);
  } else if (type === 'touch') {
    ctx.arc(point.x, point.y, radius / 2, 0, Math.PI * 2);
  } else {
    ctx.moveTo(point.x, point.y - radius / 2);
    ctx.lineTo(point.x + radius / 2, point.y);
    ctx.lineTo(point.x, point.y + radius / 2);
    ctx.lineTo(point.x - radius / 2, point.y);
    ctx.closePath();
  }
  ctx.stroke();
  ctx.restore();
}

function drawNote(
  ctx: CanvasRenderingContext2D,
  type: DemoKind,
  point: Projected,
  size: number,
): void {
  ctx.save();
  ctx.globalAlpha = 0.96;
  ctx.fillStyle = NOTE_FILL;
  ctx.strokeStyle = NOTE;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  if (type === 'tap') {
    ctx.rect(point.x - size / 2, point.y - size / 2, size, size);
  } else if (type === 'touch') {
    ctx.arc(point.x, point.y, size / 2, 0, Math.PI * 2);
  } else {
    ctx.moveTo(point.x, point.y - size / 2);
    ctx.lineTo(point.x + size / 2, point.y);
    ctx.lineTo(point.x, point.y + size / 2);
    ctx.lineTo(point.x - size / 2, point.y);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawBurst(ctx: CanvasRenderingContext2D, point: Projected, hitT: number, base: number): void {
  if (hitT <= 0 || hitT >= 1) return;
  ctx.save();
  ctx.strokeStyle = HIT;
  ctx.lineWidth = 3;
  ctx.globalAlpha = (1 - hitT) * 0.9;
  ctx.beginPath();
  ctx.arc(point.x, point.y, base * (0.45 + hitT * 0.9), 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = (1 - hitT) * 0.45;
  ctx.beginPath();
  ctx.arc(point.x, point.y, base * (0.75 + hitT * 1.3), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  project: Projector,
): void {
  const cx = w / 2;
  const judgeY = h * 0.72;
  const glow = ctx.createRadialGradient(cx, judgeY, 2, cx, judgeY, w * 0.62);
  glow.addColorStop(0, 'rgba(34,211,238,0.18)');
  glow.addColorStop(0.45, 'rgba(34,211,238,0.05)');
  glow.addColorStop(1, 'rgba(34,211,238,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  for (const lane of [-1, -0.5, 0, 0.5, 1]) {
    const far = project(lane, 0, 1);
    const near = project(lane, 0, 0);
    ctx.strokeStyle = lane === 0 ? 'rgba(103,232,249,0.34)' : 'rgba(103,232,249,0.16)';
    ctx.lineWidth = lane === 0 ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(far.x, far.y);
    ctx.lineTo(near.x, near.y);
    ctx.stroke();
  }
  for (let i = 0; i <= 7; i++) {
    const z = i / 7;
    const left = project(-1, 0, z);
    const right = project(1, 0, z);
    ctx.strokeStyle = 'rgba(103,232,249,0.13)';
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.35 + (1 - z) * 0.65;
    ctx.beginPath();
    ctx.moveTo(left.x, left.y);
    ctx.lineTo(right.x, right.y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawNoteDemo(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  kind: DemoKind,
  t: number,
): void {
  const view = { w, h, aspect: w / h, cd: fitCameraDistance2D(w / h) };
  const noteBuf: PerspPoint2D = { x: 0, y: 0, scale: 0, alpha: 0 };
  const floorBuf: PerspPoint2D = { x: 0, y: 0, scale: 0, alpha: 0 };

  // Same projection as GameCanvas2D: world position + depth -> screen.
  const project: Projector = (x, y, z) => {
    const ok = projectInto2D(noteBuf, view, x * 2.4, y * 1.5, z, NOTE_SPAWN_LIMIT);
    return {
      x: ok ? noteBuf.x : -9999,
      y: ok ? noteBuf.y : -9999,
      z,
      scale: ok ? noteBuf.scale : 0,
      alpha: noteBuf.alpha,
      visible: ok,
    };
  };
  const projectFloor: Projector = (x, y, z) => {
    const nz = FLOOR_FAR_Z * (1 - clamp(z));
    const ok = projectInto2D(floorBuf, view, x * 3.8, y * 2.5, nz, FLOOR_SPAWN_LIMIT);
    return {
      x: ok ? floorBuf.x : -9999,
      y: ok ? floorBuf.y : -9999,
      z: nz,
      scale: ok ? floorBuf.scale : 0,
      alpha: floorBuf.alpha,
      visible: ok,
    };
  };

  ctx.clearRect(0, 0, w, h);
  drawBackground(ctx, w, h, projectFloor);
  if (kind === 'tap') drawTap(ctx, project, t);
  else if (kind === 'touch') drawTouch(ctx, project, t);
  else drawSlide(ctx, project, t);
}

function drawTap(ctx: CanvasRenderingContext2D, project: Projector, t: number): void {
  const cycle = t % 2400;
  const approach = clamp((cycle - 100) / 1100);
  const hitT = clamp((cycle - 1200) / 620);
  const plane = project(0, -0.9, 0);
  const note = project(0, -0.9, NOTE_FAR_Z * (1 - approach));
  const noteSize = 18 + 34 * note.scale;
  drawJudge(ctx, 'tap', plane, 56, hitT > 0 ? 1 - hitT : 0.15 + 0.75 * approach, hitT);
  if (hitT <= 0 && approach > 0.27) drawNote(ctx, 'tap', note, noteSize);
  if (cycle > 880 && cycle < 1260) {
    const p = clamp((cycle - 880) / 320);
    drawFinger(ctx, plane.x + 34 * (1 - p), plane.y + 52 * (1 - p), clamp(p * 2.4));
  }
  drawBurst(ctx, plane, hitT, 34);
}

function drawTouch(ctx: CanvasRenderingContext2D, project: Projector, t: number): void {
  const cycle = t % 3000;
  const xs = [-0.72, 0, 0.72];
  const approachMs = 800;
  const sweepStart = 900;
  const sweepMs = 1200;
  const sweep = clamp((cycle - sweepStart) / sweepMs);
  for (let i = 0; i < xs.length; i++) {
    const hitAt = sweepStart + sweepMs * ((xs[i] + 1) / 2);
    const progress = clamp((cycle - (hitAt - approachMs)) / approachMs);
    const plane = project(xs[i], -0.9, 0);
    const note = project(xs[i], -0.9, NOTE_FAR_Z * (1 - progress));
    const hitT = clamp((cycle - hitAt) / 480);
    drawJudge(ctx, 'touch', plane, 34, hitT > 0 ? 1 - hitT : 0.15 + 0.63 * progress, hitT);
    if (hitT <= 0 && progress > 0.27) drawNote(ctx, 'touch', note, 18 + 20 * note.scale);
    drawBurst(ctx, plane, hitT, 22);
  }
  if (sweep > 0 && sweep < 1) {
    const finger = project(-1 + sweep * 2, -0.9, 0);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(project(-1, -0.9, 0).x, finger.y);
    ctx.lineTo(finger.x, finger.y);
    ctx.stroke();
    ctx.restore();
    drawFinger(ctx, finger.x, finger.y - 5, 1);
  }
}

function drawSlide(ctx: CanvasRenderingContext2D, project: Projector, t: number): void {
  const cycle = t % 3200;
  const basePath: Array<{ x: number; y: number }> = [
    { x: -0.92, y: -0.95 },
    { x: -0.48, y: -0.55 },
    { x: 0.12, y: -0.85 },
    { x: 0.86, y: -1.0 },
  ];
  const hitStart = 1100;
  const hitGap = 400;
  const approachMs = 800;
  const hitAt = (index: number) => hitStart + index * hitGap;
  const fingerP = clamp((cycle - hitStart) / (hitGap * (basePath.length - 1)));
  const progresses = basePath.map((_, index) =>
    clamp((cycle - (hitAt(index) - approachMs)) / approachMs));
  const path: Point3D[] = basePath.map((point, index) => ({
    ...point,
    z: NOTE_FAR_Z * (1 - progresses[index]),
  }));
  const landingPath: Point3D[] = basePath.map((point) => ({ ...point, z: 0 }));
  // Catmull-Rom keeps the slide pipe as one smooth curved tube instead of hard joints.
  const at = (nodes: Point3D[], progress: number): Point3D => {
    const p = clamp(progress);
    const seg = p * (nodes.length - 1);
    const index = Math.min(nodes.length - 2, Math.floor(seg));
    const t = seg - index;
    const p0 = nodes[Math.max(0, index - 1)];
    const p1 = nodes[index];
    const p2 = nodes[index + 1];
    const p3 = nodes[Math.min(nodes.length - 1, index + 2)];
    const t2 = t * t;
    const t3 = t2 * t;
    const curve = (a: number, b: number, c: number, d: number) =>
      0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2
        + (-a + 3 * b - 3 * c + d) * t3);
    return {
      x: curve(p0.x, p1.x, p2.x, p3.x),
      y: curve(p0.y, p1.y, p2.y, p3.y),
      z: curve(p0.z, p1.z, p2.z, p3.z),
    };
  };

  const pathStart = fingerP > 0 ? fingerP : 0;
  const samples: Projected[] = [];
  for (let i = 0; i <= 36; i++) {
    const q = at(path, pathStart + (1 - pathStart) * (i / 36));
    samples.push(project(q.x, q.y, q.z));
  }
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    ctx.strokeStyle = 'rgba(103,232,249,0.24)';
    ctx.lineWidth = 18 * Math.max(0.25, (a.scale + b.scale) / 2);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(103,232,249,0.72)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  ctx.restore();

  const lastHitAt = hitAt(path.length - 1);
  const showFinger = fingerP > 0 && cycle < lastHitAt + 300;
  if (showFinger) {
    const trailStart = Math.max(0, fingerP - 0.14);
    ctx.save();
    ctx.strokeStyle = NOTE;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const q = at(landingPath, trailStart + (fingerP - trailStart) * (i / 16));
      const point = project(q.x, q.y, q.z);
      if (i === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  for (let i = 0; i < path.length; i++) {
    const point = project(path[i].x, path[i].y, path[i].z);
    const landing = project(path[i].x, path[i].y, 0);
    const hitT = clamp((cycle - hitAt(i)) / 480);
    drawJudge(ctx, 'slide', landing, 28, hitT > 0 ? 1 - hitT : 0.15 + 0.65 * progresses[i], hitT);
    if (hitT <= 0 && progresses[i] > 0.27) drawNote(ctx, 'slide', point, 22 * point.scale + 6);
    drawBurst(ctx, landing, hitT, 18);
  }

  if (showFinger) {
    const q = at(landingPath, fingerP);
    const point = project(q.x, q.y, q.z);
    drawFinger(ctx, point.x, point.y - 2, 1);
  }
}
