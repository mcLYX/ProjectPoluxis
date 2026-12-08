import React, { useEffect, useRef } from 'react';
import type { BeatmapItem } from '../types/beatmap';
import { type Rgb, hexToRgb, smoothstep } from './covers/cover3d';
import { ART_W, ART_H, COVER_DPR_MAX, COVER_FRAME_MS } from './covers/shared';
import { type NeonSceneCache, buildNeonSceneCache, renderNeonCyberspaceScene } from './covers/neonCyberspaceCover';
import { type NebulaSceneCache, buildNebulaSceneCache, renderNebulaDriftScene } from './covers/nebulaDriftCover';
import { type CinderSceneCache, buildCinderSceneCache, renderCinderToCrystalScene } from './covers/cinderToCrystalCover';
import { type TutorialSceneCache, buildTutorialSceneCache, renderTutorialCover } from './covers/tutorialCover';

export type BuiltinDynamicCoverId =
  | 'neon-cyberspace'
  | 'nebula-drift'
  | 'cinder-to-crystal'
  | 'tutorial';

const BUILTIN_COVER_IDS = new Set<string>([
  'neon-cyberspace',
  'nebula-drift',
  'cinder-to-crystal',
  'tutorial',
]);

const BUILTIN_SHORT_ID_MAP: Record<string, BuiltinDynamicCoverId> = {
  neon: 'neon-cyberspace',
  nebula: 'nebula-drift',
  cinder: 'cinder-to-crystal',
  tutorial: 'tutorial',
};

export function isBuiltinDynamicCoverId(
  id: string,
): id is BuiltinDynamicCoverId {
  return BUILTIN_COVER_IDS.has(id);
}

/**
 * 解析 Built-in 曲目对应的动态封面 ID（兼容 buildBuiltinAlbum 截断后的短 id 如 neon/nebula/cinder）。
 * Event Showcase（'event-showcase' / 'event'）刻意不纳入，保留默认封面。
 */
export function resolveBuiltinDynamicCoverId(
  item: BeatmapItem,
): BuiltinDynamicCoverId | null {
  if (item.type !== 'song') return null;
  for (const d of item.difficulties) {
    if (d.chartFile?.startsWith('embedded://')) {
      const emb = d.chartFile.slice('embedded://'.length);
      if (isBuiltinDynamicCoverId(emb)) return emb;
    }
  }
  if (isBuiltinDynamicCoverId(item.id)) return item.id;
  if (item.source === 'builtin' && item.id in BUILTIN_SHORT_ID_MAP) {
    return BUILTIN_SHORT_ID_MAP[item.id];
  }
  return null;
}

interface BuiltinDynamicCoverProps {
  trackId: BuiltinDynamicCoverId;
  accent: string;
  isExpanded: boolean;
  inResult?: boolean;
}

// ==================== React 组件封装（零闪烁固定画幅 + 展开慢→快 / 收起快→慢平滑状态机） ====================

const LOOP_SECONDS: Record<BuiltinDynamicCoverId, number> = {
  'neon-cyberspace': 16,
  'nebula-drift': 12,
  'cinder-to-crystal': 12,
  tutorial: 6,
};

// 模块级场景离屏缓存（按 trackId + accent + dpr 复用，避免页面切换/重挂载时重复烘焙）
let sharedNeonCache: NeonSceneCache | null = null;
let sharedNebulaCache: NebulaSceneCache | null = null;
let sharedCinderCache: CinderSceneCache | null = null;
let sharedTutorialCache: TutorialSceneCache | null = null;

export const BuiltinDynamicCover: React.FC<BuiltinDynamicCoverProps> = ({
  trackId,
  accent,
  isExpanded,
  inResult = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const accentRgbRef = useRef<Rgb>(hexToRgb(accent));
  accentRgbRef.current = hexToRgb(accent);

  // 目标运行态：卡片展开或处于结算界面时激活动态循环；收起态保持静态
  const wantActiveRef = useRef<boolean>(isExpanded || inResult);
  wantActiveRef.current = isExpanded || inResult;

  // 持久化的平滑过渡状态（避免 props 变化重启或重置画面）
  const awakeRef = useRef<number>(inResult ? 1 : 0);
  const animTimeRef = useRef<number>(0);
  const wakeLoopRef = useRef<(() => void) | null>(null);

  // 初始化画布与渲染管线（仅在 trackId 改变时执行；画布尺寸固定不再变更 → 杜绝展开/收起闪烁！）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    // 固定内部分辨率（覆盖展开态 420×560 与结算态 600×720），配合 CSS object-cover 无损裁切
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, COVER_DPR_MAX));
    canvas.width = Math.round(ART_W * dpr);
    canvas.height = Math.round(ART_H * dpr);

    const loopSec = LOOP_SECONDS[trackId];
    let rafId = 0;
    let running = false;
    let lastTs = 0;
    let lastDrawTs = 0;
    let isVisible = true;
    let reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const computeSpeed = (awake: number) => Math.pow(smoothstep(0, 1, awake), 1.45);

    const drawFrame = (tLoop: number, awake: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const col = accentRgbRef.current;
      const speed = computeSpeed(awake);
      const cacheKey = `${col.r},${col.g},${col.b}:${dpr}`;
      if (trackId === 'neon-cyberspace') {
        if (!sharedNeonCache || sharedNeonCache.key !== cacheKey) {
          sharedNeonCache = buildNeonSceneCache(col, dpr, ctx);
        }
        renderNeonCyberspaceScene(ctx, col, tLoop, speed, sharedNeonCache);
      } else if (trackId === 'nebula-drift') {
        if (!sharedNebulaCache || sharedNebulaCache.key !== cacheKey) {
          sharedNebulaCache = buildNebulaSceneCache(col, dpr);
        }
        renderNebulaDriftScene(ctx, col, tLoop, awake, sharedNebulaCache);
      } else if (trackId === 'tutorial') {
        if (!sharedTutorialCache || sharedTutorialCache.key !== cacheKey) {
          sharedTutorialCache = buildTutorialSceneCache(col, dpr);
        }
        renderTutorialCover(ctx, col, tLoop, awake, sharedTutorialCache);
      } else {
        if (!sharedCinderCache || sharedCinderCache.key !== cacheKey) {
          sharedCinderCache = buildCinderSceneCache(col, dpr);
        }
        renderCinderToCrystalScene(ctx, col, tLoop, speed, sharedCinderCache);
      }
    };

    // 首帧只初始化 awake；真正的首绘交给 ensureRunning()，避免收起态每个
    // 实例连续做两次完整场景渲染（进专辑时 3 张卡叠加会明显卡顿）。
    const initialAwake = reducedMotion ? 0 : (wantActiveRef.current ? awakeRef.current : 0);
    awakeRef.current = initialAwake;

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      running = false;
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!running) return;
      if (document.hidden || !isVisible) {
        running = false;
        return;
      }

      // Atmospheric loop: 30fps is visually indistinguishable here and halves
      // per-frame CPU on weak devices. Keep the rAF chain alive for timing.
      if (lastDrawTs > 0) {
        const elapsed = now - lastDrawTs;
        // 留出 1.5ms vsync 抖动容差，避免 60Hz 屏下因 33.2ms < 33.33ms 掉到 20fps
        if (elapsed < COVER_FRAME_MS - 1.5) {
          rafId = requestAnimationFrame(tick);
          return;
        }
        // 累加固定步长维持平均 30fps；若间隔超过 2 帧（如切后台恢复）则直接对齐 now
        lastDrawTs = elapsed > COVER_FRAME_MS * 2 ? now : lastDrawTs + COVER_FRAME_MS;
      } else {
        lastDrawTs = now;
      }

      const dt = lastTs > 0 ? Math.min(0.05, Math.max(0, (now - lastTs) / 1000)) : 0.016;
      lastTs = now;

      const targetAwake = !reducedMotion && wantActiveRef.current ? 1 : 0;
      let awake = awakeRef.current;

      // 帧率无关指数缓动：展开时由慢到快加速过渡（~1.25s），收起时由快到慢平稳刹停（~0.95s）
      const rate = targetAwake > awake ? 2.15 : 2.85;
      awake += (targetAwake - awake) * (1 - Math.exp(-rate * dt));

      // 速度曲线：展开时从极慢渐进加速至全速，收起时平滑减速直至静止，零跳帧/零倒退
      const speed = computeSpeed(awake);
      animTimeRef.current += dt * speed;
      if (animTimeRef.current >= loopSec) {
        animTimeRef.current %= loopSec;
      }

      if (targetAwake === 0 && awake < 0.0025) {
        // 已完全平滑落回静态：锁定 awake=0，保留连续相位（定格于当下优雅画面）并停止 rAF
        awakeRef.current = 0;
        drawFrame((animTimeRef.current % loopSec) / loopSec, 0);
        running = false;
        return;
      }

      if (targetAwake === 1 && awake > 0.998) {
        awake = 1;
      }

      awakeRef.current = awake;
      const tLoop = (animTimeRef.current % loopSec) / loopSec;
      drawFrame(tLoop, awake);

      rafId = requestAnimationFrame(tick);
    };

    const ensureRunning = () => {
      const shouldRun =
        !document.hidden &&
        isVisible &&
        !reducedMotion &&
        (wantActiveRef.current || awakeRef.current > 0.0025);
      if (!shouldRun) {
        drawFrame(
          (animTimeRef.current % loopSec) / loopSec,
          reducedMotion ? 0 : awakeRef.current,
        );
        return;
      }
      if (!running) {
        running = true;
        lastTs = 0;
        lastDrawTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    };

    wakeLoopRef.current = ensureRunning;
    ensureRunning();

    const interObs =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isVisible = entries[0]?.isIntersecting ?? true;
              if (isVisible) ensureRunning();
              else stopLoop();
            },
            { threshold: 0.02 },
          )
        : null;
    interObs?.observe(canvas);

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else ensureRunning();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        stopLoop();
        awakeRef.current = 0;
        drawFrame((animTimeRef.current % loopSec) / loopSec, 0);
      } else {
        ensureRunning();
      }
    };
    mql?.addEventListener?.('change', onMotionChange);

    return () => {
      wakeLoopRef.current = null;
      stopLoop();
      interObs?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      mql?.removeEventListener?.('change', onMotionChange);
    };
  }, [trackId]);

  // 响应展开 / 收起 / 结算 / 强调色变化：平滑加速或减速动画循环，绝不重置画布尺寸
  useEffect(() => {
    wakeLoopRef.current?.();
  }, [isExpanded, inResult, accent]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
      style={{ transform: 'translateZ(0)' }}
      aria-hidden="true"
    />
  );
};
