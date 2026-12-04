/**
 * 轻量级 3D 场景投影与着色工具（零外部依赖，供 Built-in 动态封面场景使用）。
 * 支持相机偏移/微摆、透视投影、3D 建筑/晶体盒体构造、面法线光照与平滑缓动。
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
  scale: number;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 34, g: 211, b: 238 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: Math.round(a.r + (b.r - a.r) * k),
    g: Math.round(a.g + (b.g - a.g) * k),
    b: Math.round(a.b + (b.b - a.b) * k),
  };
}

export function rgbaStr(c: Rgb, a: number): string {
  const clamped = a <= 0 ? 0 : a >= 1 ? 1 : Math.round(a * 1000) / 1000;
  return `rgba(${c.r},${c.g},${c.b},${clamped})`;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1));
  return t * t * (3 - 2 * t);
}

/** 围绕原点执行 Z -> X -> Y 欧拉旋转。 */
export function rotateVec3(
  v: Vec3,
  rx: number,
  ry: number,
  rz: number,
): Vec3 {
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const x1 = v.x * cz - v.y * sz;
  const y1 = v.x * sz + v.y * cz;
  const z1 = v.z;

  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y2 = y1 * cx - z1 * sx;
  const z2 = y1 * sx + z1 * cx;
  const x2 = x1;

  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  return {
    x: x2 * cy + z2 * sy,
    y: y2,
    z: -x2 * sy + z2 * cy,
  };
}

/** 透视投影：坐标系中 +X 向右、+Y 向下、+Z 向屏幕深处（远离观察者）。 */
export function projectPoint(
  v: Vec3,
  vpX: number,
  vpY: number,
  fov: number,
  camZ: number,
  camX = 0,
  camY = 0,
): ProjectedPoint {
  const dz = Math.max(0.25, v.z - camZ);
  const scale = fov / dz;
  return {
    x: vpX + (v.x - camX) * scale,
    y: vpY + (v.y - camY) * scale,
    z: dz,
    scale,
  };
}

/** 计算多边形面片的几何中心、平均深度和外向单位法线（要求顶点按面向相机逆时针或提供中心参考）。 */
export function computeFaceNormal(
  verts: Vec3[],
  indices: number[],
  refCenter?: Vec3,
): { avgZ: number; normal: Vec3; center: Vec3 } {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < indices.length; i++) {
    const p = verts[indices[i]];
    sx += p.x;
    sy += p.y;
    sz += p.z;
  }
  const n = indices.length || 1;
  const center = { x: sx / n, y: sy / n, z: sz / n };

  const a = verts[indices[0]];
  const b = verts[indices[1]];
  const c = verts[indices[2]];
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;

  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;

  if (refCenter) {
    const dx = center.x - refCenter.x;
    const dy = center.y - refCenter.y;
    const dz = center.z - refCenter.z;
    if (nx * dx + ny * dy + nz * dz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
  }

  const len = Math.hypot(nx, ny, nz) || 1;
  return {
    avgZ: center.z,
    center,
    normal: { x: nx / len, y: ny / len, z: nz / len },
  };
}

export function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** 确定性伪随机哈希，返回 [0, 1)。 */
export function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** 绘制投影后的封闭多边形路径。 */
export function tracePoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

/** 绘制带发光光晕的霓虹灯管线段（外晕 + 主光管 + 白热灯芯）。
 *  使用 Path2D 复用几何路径，避免每层描边重复遍历顶点；远景细小灯管自动降级为 2 Pass。 */
export function drawNeonTube(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  color: Rgb,
  width: number,
  intensity = 1,
  closed = false,
): void {
  if (pts.length < 2 || intensity <= 0.01) return;

  const prevCap = ctx.lineCap;
  const prevJoin = ctx.lineJoin;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const usePath2D = typeof Path2D !== 'undefined';
  let path: Path2D | null = null;
  if (usePath2D) {
    path = new Path2D();
    path.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) path.lineTo(pts[i].x, pts[i].y);
    if (closed) path.closePath();
  }

  const strokeCurrent = () => {
    if (path) {
      ctx.stroke(path);
    } else {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      if (closed) ctx.closePath();
      ctx.stroke();
    }
  };

  // 远景/极细灯管 LOD：合并为 2 Pass（外晕 + 主亮芯），减少一半宽描边开销
  if (width < 1.15 || intensity < 0.35) {
    ctx.strokeStyle = rgbaStr(color, 0.36 * intensity);
    ctx.lineWidth = width * 3.2;
    strokeCurrent();

    ctx.strokeStyle = rgbaStr(lerpRgb(color, { r: 255, g: 255, b: 255 }, 0.55), 0.92 * intensity);
    ctx.lineWidth = Math.max(0.8, width);
    strokeCurrent();
  } else {
    // 外层大气散射
    ctx.strokeStyle = rgbaStr(color, 0.16 * intensity);
    ctx.lineWidth = width * 5.2;
    strokeCurrent();

    // 中层霓虹光晕
    ctx.strokeStyle = rgbaStr(color, 0.42 * intensity);
    ctx.lineWidth = width * 2.4;
    strokeCurrent();

    // 玻璃灯管主体
    ctx.strokeStyle = rgbaStr(lerpRgb(color, { r: 255, g: 255, b: 255 }, 0.35), 0.92 * intensity);
    ctx.lineWidth = width;
    strokeCurrent();

    // 中心白热放电丝
    ctx.strokeStyle = rgbaStr({ r: 255, g: 255, b: 255 }, 0.9 * intensity);
    ctx.lineWidth = Math.max(0.75, width * 0.38);
    strokeCurrent();
  }

  ctx.lineCap = prevCap;
  ctx.lineJoin = prevJoin;
}
