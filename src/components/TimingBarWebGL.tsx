import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { JUDGEMENT_COLORS, JUDGEMENT_THRESHOLDS } from '../utils/scoring';
import {
  BAR_HEIGHT_PX,
  X_INSET,
  buildTimingBandStops,
  hexToRgb,
  markerT,
  type TimingBarHandle,
  type TimingMarker,
} from './timingBarShared';

/** 同时传给 shader 的命中数上限（uniform 数组长度，必须与 GLSL 里的常量一致）。 */
const MAX_HITS = 8;
/** 命中光斑的生命周期（秒）。 */
const HIT_LIFE = 0.7;

const VERT_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

/**
 * 单 pass 片元着色器：语义渐变（1D 纹理）× fbm 噪声流动 × 垂直衰减 × 命中高光。
 * 结构对照 from_arena/GlowEdge.tsx，差异只在：
 *  - 条带高度从 56~104px 收到 40px，衰减系数原样保留即可（y 已归一化）；
 *  - 去掉 lowQuality 分支（Lite 画质直接走 CSS 回退版）；
 *  - 命中由 ref 命令式写入，不再每帧比较 props 数组。
 */
const FRAG_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;
uniform float uTime;
uniform sampler2D uGradient;
uniform vec4 uHits[${MAX_HITS}];
uniform vec3 uHitColors[${MAX_HITS}];

float hash(float n) { return fract(sin(n) * 43758.5453123); }

float vnoise(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash(i), hash(i + 1.0), f);
}

float fbm(float x) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(x);
    x = x * 2.11 + 13.7;
    a *= 0.5;
  }
  return v;
}

void main() {
  float x = vUv.x;
  float y = 1.0 - vUv.y;   // 0 = 条带顶边，1 = 底边
  float t = uTime;

  vec3 base = texture2D(uGradient, vec2(x, 0.5)).rgb;

  // ---- 极光流场 -------------------------------------------------------------
  float n1 = fbm(x * 3.1 + t * 0.11);
  float n2 = fbm(x * 8.7 - t * 0.23 + 5.7);
  float flow = mix(n1, n2, 0.45);
  flow = smoothstep(0.22, 0.88, flow);
  float sweep = 0.5 + 0.5 * sin(x * 7.5 - t * 0.6);
  float energy = 0.62 + 0.68 * flow * (0.65 + 0.35 * sweep);

  // ---- 垂直衰减：顶边硬亮，向下溶散 -----------------------------------------
  float body = exp(-y * 4.2);
  float hot  = exp(-y * 22.0);
  float rim  = exp(-y * 110.0);
  float haze = exp(-y * 1.6);

  vec3 col = base * (body * 0.70 * energy + haze * 0.12);
  col += vec3(0.90, 0.96, 1.0) * hot * (0.16 + 0.40 * flow);
  col += vec3(1.0) * rim * (0.22 + 0.45 * flow);

  // 幕帘：一条随噪声缓慢起伏的亮带
  float curtainPos = 0.28 + 0.18 * sin(t * 0.42 + x * 6.5);
  float cq = (y - curtainPos) / 0.30;
  col += base * exp(-cq * cq) * flow * 0.09;

  // ---- 判定响应：双层高斯（窄核给精确读数 + 宽肩跟着极光流动）----------------
  for (int i = 0; i < ${MAX_HITS}; i++) {
    vec4 rp = uHits[i];
    float age = t - rp.y;
    if (rp.y > 0.0 && age >= 0.0 && age <= ${HIT_LIFE}) {
      float drift = (flow - 0.5) * 0.008;
      float dx = (x + drift) - rp.x;
      float qc = dx / 0.022;
      float qs = dx / 0.055;
      float core = exp(-qc * qc);
      float shoulder = exp(-qs * qs) * (0.65 + 0.55 * flow);
      float vEnv = exp(-y * 3.2);
      float fade = 1.0 - age / ${HIT_LIFE};
      fade = fade * fade;
      vec3 rc = uHitColors[i];
      col += mix(rc, vec3(1.0), 0.55) * core * vEnv * fade * 1.05;
      col += (base * 0.9 + rc * 0.6) * shoulder * vEnv * fade * 0.42;
    }
  }

  // 底边必须精确溶到 0，否则 canvas 边界会切出一条硬线
  col *= 1.0 - smoothstep(0.34, 1.0, y);

  // 两端羽化，marker 不会被屏幕边缘截断
  float hf = smoothstep(0.0, ${X_INSET}, x) * (1.0 - smoothstep(${1 - X_INSET}, 1.0, x));
  col *= hf;

  float a = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  gl_FragColor = vec4(col, a);
}
`;

interface HitGlow {
  /** 归一化横向位置 0~1。 */
  x: number;
  /** 以组件挂载为原点的秒数。 */
  birth: number;
  rgb: [number, number, number];
}

/**
 * 判定条的 **WebGL 版**（3D 画质使用）。
 *
 * 一个全屏三角形 + 单 pass 片元着色器，语义渐变作为 1D 纹理喂进去：
 * 判定命中不是"额外画一个图标"，而是把光场在对应 x 处点亮（窄核 + 宽肩双层高斯），
 * 所以看起来是极光那一段被打亮了，并向下散出光。
 *
 * 拿不到上下文 / 编译失败 → 什么都不渲染（push 静默丢弃）。
 */
export const TimingBarWebGL = forwardRef<TimingBarHandle, { accentColor?: string }>(
  function TimingBarWebGL(_props, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const hitsRef = useRef<HitGlow[]>([]);
    const startRef = useRef(performance.now());
    const [failed, setFailed] = useState(false);

    useImperativeHandle(
      ref,
      () => ({
        push(marker: TimingMarker) {
          /* 拿不到 WebGL 上下文时整条静默（不再有 CSS 降级版：Lite 走画布自绘，
           * 而能跑 3D 画质的设备本身就必须支持 WebGL）。 */
          if (failed) return;
          hitsRef.current.push({
            x: markerT(marker),
            birth: (performance.now() - startRef.current) / 1000,
            rgb: hexToRgb(JUDGEMENT_COLORS[marker.type]?.hex ?? '#ffffff'),
          });
          if (hitsRef.current.length > MAX_HITS) {
            hitsRef.current.splice(0, hitsRef.current.length - MAX_HITS);
          }
        },
      }),
      [failed]
    );

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const gl = canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
      });
      if (!gl) {
        setFailed(true);
        return;
      }

      const compile = (type: number, src: string): WebGLShader | null => {
        const sh = gl.createShader(type);
        if (!sh) return null;
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
          console.warn('TimingBar shader compile error:', gl.getShaderInfoLog(sh));
          gl.deleteShader(sh);
          return null;
        }
        return sh;
      };

      const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
      if (!vs || !fs) {
        setFailed(true);
        return;
      }

      const prog = gl.createProgram();
      if (!prog) {
        setFailed(true);
        return;
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.warn('TimingBar program link error:', gl.getProgramInfoLog(prog));
        gl.deleteProgram(prog);
        setFailed(true);
        return;
      }
      gl.useProgram(prog);

      // 覆盖整个条带的单个三角形
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      // 语义渐变 → 1D 纹理（按当前 JUDGE 档位动态生成）
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const gc = document.createElement('canvas');
      gc.width = 512;
      gc.height = 1;
      const c2 = gc.getContext('2d');
      let lastBandSig = '';
      const syncGradientTexture = () => {
        if (!c2) return;
        const sig = `${JUDGEMENT_THRESHOLDS.S_PERFECT}|${JUDGEMENT_THRESHOLDS.PERFECT}|${JUDGEMENT_THRESHOLDS.GOOD}`;
        if (sig === lastBandSig) return;
        lastBandSig = sig;
        const stops = buildTimingBandStops(
          JUDGEMENT_THRESHOLDS.S_PERFECT,
          JUDGEMENT_THRESHOLDS.PERFECT,
          JUDGEMENT_THRESHOLDS.GOOD,
        );
        const lg = c2.createLinearGradient(0, 0, 512, 0);
        stops.forEach(([p, c]) => lg.addColorStop(p, c));
        c2.clearRect(0, 0, 512, 1);
        c2.fillStyle = lg;
        c2.fillRect(0, 0, 512, 1);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, gc);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      };
      syncGradientTexture();

      const uTime = gl.getUniformLocation(prog, 'uTime');
      const uGrad = gl.getUniformLocation(prog, 'uGradient');
      const uHitsLoc = gl.getUniformLocation(prog, 'uHits') || gl.getUniformLocation(prog, 'uHits[0]');
      const uHitColorsLoc =
        gl.getUniformLocation(prog, 'uHitColors') || gl.getUniformLocation(prog, 'uHitColors[0]');

      gl.uniform1i(uGrad, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);

      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      // 预乘 alpha 的加光叠加：光加在场景上，而不是盖住场景
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);

      const resize = () => {
        // DPR 封顶 1.5：条带只有 40px 高，再高的采样肉眼无收益但会白烧带宽
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const w = canvas.clientWidth || window.innerWidth;
        const h = canvas.clientHeight || BAR_HEIGHT_PX;
        canvas.width = Math.max(1, Math.round(w * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        gl.viewport(0, 0, canvas.width, canvas.height);
      };
      resize();
      window.addEventListener('resize', resize);

      const hitData = new Float32Array(MAX_HITS * 4);
      const hitColors = new Float32Array(MAX_HITS * 3);

      let raf = 0;
      const render = () => {
        raf = requestAnimationFrame(render);
        syncGradientTexture();
        const now = (performance.now() - startRef.current) / 1000;

        if (hitsRef.current.length) {
          hitsRef.current = hitsRef.current.filter((h) => now - h.birth <= HIT_LIFE + 0.05);
        }

        hitData.fill(0);
        hitColors.fill(0);
        const list = hitsRef.current;
        const n = Math.min(list.length, MAX_HITS);
        for (let i = 0; i < n; i++) {
          hitData[i * 4] = list[i].x;
          hitData[i * 4 + 1] = list[i].birth;
          hitColors[i * 3] = list[i].rgb[0];
          hitColors[i * 3 + 1] = list[i].rgb[1];
          hitColors[i * 3 + 2] = list[i].rgb[2];
        }

        gl.useProgram(prog);
        gl.uniform1f(uTime, now);
        if (uHitsLoc) gl.uniform4fv(uHitsLoc, hitData);
        if (uHitColorsLoc) gl.uniform3fv(uHitColorsLoc, hitColors);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      raf = requestAnimationFrame(render);

      return () => {
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
        gl.deleteBuffer(buf);
        gl.deleteTexture(tex);
        gl.deleteProgram(prog);
        /* 上下文要还回去：本组件随 playSession 重挂（App 上的 key），一局一个
         * context 会累积到浏览器的上限。但不能在 cleanup 里同步丢 —— StrictMode
         * 是 cleanup 后立刻再 mount，同步丢会让第二次拿到的 context 不可用。
         * 延迟一拍按「canvas 是否还在文档里」判断：真卸载才丢。 */
        const lose = gl.getExtension('WEBGL_lose_context');
        window.setTimeout(() => {
          if (!canvas.isConnected) lose?.loseContext();
        }, 0);
      };
    }, []);

    if (failed) return null;

    return (
      <div
        className="relative w-full pointer-events-none"
        style={{ height: BAR_HEIGHT_PX }}
        aria-hidden="true"
      >
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
      </div>
    );
  }
);
