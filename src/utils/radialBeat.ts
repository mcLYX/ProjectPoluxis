import type { BpmPoint } from '../types/game';
import { secondsToBeatMultiBpm, type SpeedPoint } from './beatTime';

export interface RadialBeatConfig {
  w: number;
  h: number;
  vpX: number;
  vpY: number;
  anchorBeat: number;
  anchorTimeSec: number;
  anchorScrollDist: number;
  cameraZ: number;
  judgeZ: number;
  renderDistance: number;
  unitPerSecond: number;
  bpm: number;
  offset: number;
  bpmlist?: BpmPoint[];
  speedPoints: SpeedPoint[];
  snapStep: number;
}

export function boundaryDistance(
  dx: number,
  dy: number,
  vpX: number,
  vpY: number,
  w: number,
  h: number
): number {
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return Math.max(w, h);
  const ux = dx / len;
  const uy = dy / len;
  let best = Infinity;
  if (ux > 1e-9) best = Math.min(best, (w - vpX) / ux);
  else if (ux < -1e-9) best = Math.min(best, -vpX / ux);
  if (uy > 1e-9) best = Math.min(best, (h - vpY) / uy);
  else if (uy < -1e-9) best = Math.min(best, -vpY / uy);
  if (!isFinite(best) || best <= 0) return Math.max(w, h);
  return best;
}

export function radialFraction(
  px: number,
  py: number,
  vpX: number,
  vpY: number,
  w: number,
  h: number
): number {
  const dx = px - vpX;
  const dy = py - vpY;
  const r = Math.hypot(dx, dy);
  if (r < 1e-6) return 0;
  const edge = boundaryDistance(dx, dy, vpX, vpY, w, h);
  return Math.max(0, Math.min(1, r / edge));
}

export function invertScrollDistanceFrom(
  anchorTimeSec: number,
  anchorScrollDist: number,
  targetScrollDist: number,
  speedPoints: SpeedPoint[]
): number | null {
  const delta = targetScrollDist - anchorScrollDist;
  if (delta < -1e-9) return null;
  if (delta <= 1e-9) return anchorTimeSec;

  let speed = 1;
  for (const p of speedPoints) {
    if (p.timeSec <= 0) speed = p.speed;
    else break;
  }
  if (anchorTimeSec > 0) {
    for (const p of speedPoints) {
      if (p.timeSec <= 0) continue;
      if (p.timeSec <= anchorTimeSec) speed = p.speed;
      else break;
    }
  }

  let t = anchorTimeSec;
  let remaining = delta;
  for (const p of speedPoints) {
    if (p.timeSec <= 0 || p.timeSec <= anchorTimeSec) continue;
    const dt = p.timeSec - t;
    if (dt > 0) {
      if (speed > 0) {
        const seg = dt * speed;
        if (remaining <= seg + 1e-12) return t + remaining / speed;
        remaining -= seg;
      }
      t = p.timeSec;
    }
    speed = p.speed;
  }
  if (speed <= 0) return null;
  return t + remaining / speed;
}

export function pointerToBeat(px: number, py: number, cfg: RadialBeatConfig): number {
  const u = radialFraction(px, py, cfg.vpX, cfg.vpY, cfg.w, cfg.h);
  if (u >= 1 - 1e-9) return cfg.anchorBeat;

  const depthNear = Math.max(0.01, cfg.cameraZ - cfg.judgeZ);
  const depthFar = Math.max(depthNear + 1e-4, cfg.cameraZ + cfg.renderDistance);
  const invNear = 1 / depthNear;
  const invFar = 1 / depthFar;
  const depth = 1 / (invFar + u * (invNear - invFar));
  const worldZ = cfg.cameraZ - depth;
  const scrollDelta = (cfg.judgeZ - worldZ) / Math.max(1e-6, cfg.unitPerSecond);
  const targetScrollDist = cfg.anchorScrollDist + scrollDelta;
  const targetTime = invertScrollDistanceFrom(
    cfg.anchorTimeSec,
    cfg.anchorScrollDist,
    targetScrollDist,
    cfg.speedPoints
  );
  if (targetTime == null) return cfg.anchorBeat;

  let beat = secondsToBeatMultiBpm(targetTime, cfg.bpm, cfg.offset, cfg.bpmlist);
  if (cfg.snapStep > 0) {
    beat = Math.round(beat / cfg.snapStep) * cfg.snapStep;
    if (beat < cfg.anchorBeat - 1e-9) {
      beat = Math.ceil(cfg.anchorBeat / cfg.snapStep - 1e-9) * cfg.snapStep;
    }
    beat = Math.round(beat * 1e6) / 1e6;
  }
  return Math.max(cfg.anchorBeat, beat);
}
