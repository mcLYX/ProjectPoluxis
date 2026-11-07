/**
 * Easing functions: progress t∈[0,1] → eased progress ∈[0,1] (f(0)=0, f(1)=1).
 *
 * Single source of truth, inlined into the Lite build by scripts/build-lite.mjs
 * (the Lite slide renderer consumes these to apply easing to pipe consumption).
 * No type imports — ES5-clean so it can be inlined verbatim.
 *
 * 两套语义，别混用：
 *  - `EASING_FNS`：**标量** t→t，用于标量「时间过渡」语境（speed_change 的
 *    duration 斜坡、背景切换、横截面扭转、未注入 easeXY 时图层偏移的兼容回退）。
 *    只有 4 个旧类型有定义，其余名字一律回退 linear。
 *  - `EASING_XY_FNS`：**二维** {x,y}，用于 (x,y) 坐标插值语境 —— slide 段轨迹、
 *    offset_change 图层偏移、编辑器批量 Fill。x 与 y 各自一条曲线，二者不同时
 *    轨迹不再是 A→B 直线，而是平面弧线。
 */
export var EASING_FNS = {
  linear: function (t: number) { return t; },
  'sine-in': function (t: number) { return 1 - Math.cos((t * Math.PI) / 2); },
  'sine-out': function (t: number) { return Math.sin((t * Math.PI) / 2); },
  'sine-io': function (t: number) { return (1 - Math.cos(t * Math.PI)) / 2; },
};

/**
 * 每种缓动的 x / y 曲线。⚠️ 必须定义在 `EASING_FNS` 之后：Lite 构建把本文件
 * 原样拼进同一个 IIFE，`var` 提升会让之前的引用读到 undefined。
 *
 * 旧 4 种两轴同曲线，逐点等价于原来的标量行为（因此 `xiyi`/`xoyo` 没有单独
 * 引入，它们与 sine-in/sine-out 重复）。新 6 种：
 *  - `xiyo` / `xoyi`  : 两轴分别 in/out，轨迹为弧线；
 *  - `xsine-in/out`   : 仅 x 轴非线性，y 线性；
 *  - `ysine-in/out`   : 仅 y 轴非线性，x 线性。
 */
export var EASING_XY_FNS = {
  'linear':     { x: EASING_FNS.linear,        y: EASING_FNS.linear },
  'sine-in':    { x: EASING_FNS['sine-in'],    y: EASING_FNS['sine-in'] },
  'sine-out':   { x: EASING_FNS['sine-out'],   y: EASING_FNS['sine-out'] },
  'sine-io':    { x: EASING_FNS['sine-io'],    y: EASING_FNS['sine-io'] },
  'xiyo':       { x: EASING_FNS['sine-in'],    y: EASING_FNS['sine-out'] },
  'xoyi':       { x: EASING_FNS['sine-out'],   y: EASING_FNS['sine-in'] },
  'xsine-in':   { x: EASING_FNS['sine-in'],    y: EASING_FNS.linear },
  'xsine-out':  { x: EASING_FNS['sine-out'],   y: EASING_FNS.linear },
  'ysine-in':   { x: EASING_FNS.linear,        y: EASING_FNS['sine-in'] },
  'ysine-out':  { x: EASING_FNS.linear,        y: EASING_FNS['sine-out'] },
};

/** 按名字取二维曲线对；未知名字退化成 linear（与标量语境的兜底一致）。 */
export function easingXY(name: string): { x: (t: number) => number; y: (t: number) => number } {
  return (EASING_XY_FNS as Record<string, { x: (t: number) => number; y: (t: number) => number }>)[name]
    || EASING_XY_FNS.linear;
}
