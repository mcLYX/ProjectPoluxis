import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/* Lite 没有 DOM 测试依赖；用源码结构断言锁住两条设计约定：
 *   1. ZIP 只读 liteUnzip 一处，不再注入 fflate；
 *   2. 皮肤是单份 currentSkin 的按槽位覆盖，没有优先级层栈。 */

const read = (rel: string): string => readFileSync(resolve(process.cwd(), rel), 'utf8');

const liteSkinSrc = read('src/lite/components/07b-lite-skin.js');
const liteAudioSrc = read('src/lite/components/07-audio.js');
const buildSrc = read('scripts/build-lite.mjs');
const i18nSrc = read('src/lite/components/01-i18n.js');
const templateSrc = read('src/lite/index.template.html');
const liteRendererSrc = read('src/lite/components/08-renderer.js');
const liteFeedbackSrc = read('src/lite/components/09b-feedback.js');
const liteInputSrc = read('src/lite/components/09e-input.js');
const liteRenderLoopSrc = read('src/lite/components/09c-render-loop.js');
const liteBaseCssSrc = read('src/lite/styles/base.css');
const liteInitSrc = read('src/lite/components/11-init.js');
const liteGameplayFlowSrc = read('src/lite/components/10b-gameplay-flow.js');
const liteBindingsSrc = read('src/lite/components/10f-bindings.js');
const fullscreenSrc = read('src/utils/fullscreen.ts');
const full2dSrc = read('src/components/GameCanvas2D.tsx');
const full2dJudgeBarSrc = read('src/renderers/canvas2d/drawHudAndJudgeBar.ts');

describe('Lite 皮肤导入结构', () => {
  it('复用 liteUnzip，不再注入 fflate', () => {
    expect(liteSkinSrc).toContain('liteUnzip(');
    expect(liteSkinSrc).not.toContain('fflate');
    expect(buildSrc).not.toMatch(/node_modules['"],?\s*['"]fflate/);
    expect(buildSrc).not.toContain('fflateSrc');
  });

  it('只有一份当前皮肤，导入时按槽位合并', () => {
    expect(liteSkinSrc).toContain('var currentSkin = { maps: {}, sounds: {} }');
    expect(liteSkinSrc).toContain('var nextMaps = {}');
    expect(liteSkinSrc).toContain('var nextSounds = {}');
    expect(liteSkinSrc).toMatch(/currentSkin\.maps\[mk\]\s*=\s*nextMaps\[mk\]/);
    expect(liteSkinSrc).toMatch(/currentSkin\.sounds\[sk\]\s*=\s*nextSounds\[sk\]/);
    // 旧语义：层栈 + 每次导入 unshift 到最高优先级。
    expect(liteSkinSrc).not.toMatch(/layers\.unshift\(/);
    expect(liteSkinSrc).not.toContain('soundBlobs');
    expect(liteSkinSrc).not.toContain('layerCount');
  });

  it('音效只取当前槽位，失败/缺失时保留当前生效 buffer', () => {
    expect(liteAudioSrc).toContain('LiteSkin.soundBlob(');
    expect(liteAudioSrc).not.toContain('LiteSkin.soundBlobs(');
    expect(liteAudioSrc).toContain('keep previous skin sound');
  });

  it('文案说明按槽位覆盖，而不是后导入优先', () => {
    expect(i18nSrc).not.toContain('后导入的优先');
    expect(i18nSrc).not.toContain('newer imports win');
    expect(i18nSrc).toContain('按槽位覆盖当前皮肤');
    expect(templateSrc).toContain('data-i18n="skinLabel"');
    expect(templateSrc).toContain('data-i18n="skinImport"');
  });

  it('Lite 与完整版 2D 按 backing store 与物理像素比决定缩放采样', () => {
    expect(liteRendererSrc).toContain("canvas.style.imageRendering = view.dpr > screenDpr ? 'auto' : 'pixelated'");
    expect(liteRendererSrc).toContain('ctx.imageSmoothingEnabled = false');
    expect(full2dSrc).toContain("canvasEl.style.imageRendering = view.dpr > screenDpr ? 'auto' : 'pixelated'");
    expect(full2dSrc).toContain('ctx.imageSmoothingEnabled = false');
  });

  it('Lite 与完整版 2D 的判定光点保持有效 48×34 尺寸', () => {
    for (const src of [liteFeedbackSrc, full2dJudgeBarSrc]) {
      expect(src).toContain('c.height = 16');
      expect(src).toContain('g.scale(1, 0.5)');
      expect(src).toContain('ctx.drawImage(sprite, cx - 48, -12, 96, 34)');
    }
  });

  it('Lite 老 Safari 鼠标回退把移动合并到每帧 flush，避免饿死 rAF', () => {
    expect(liteInputSrc).toContain('pendingMoves.mouse = {');
    expect(liteInputSrc).toContain('pm.record && pm.fresh');
    expect(liteInputSrc).not.toContain("handleMoveInput(p.x, p.y, 'mouse'");
    expect(liteInputSrc).not.toContain('!window._ie9NoPointerEvents) e.preventDefault()');
    expect(liteInputSrc).toContain("canvasEl.setAttribute('draggable', 'false')");
  });

  it('Lite 老浏览器缺 Int16Array 时跳过打击音生成，不中断开游', () => {
    expect(liteAudioSrc).toMatch(/synthesizeHtml5HitSound = function[\s\S]*?legacyCanMakeBlobAudio\(\)/);
    expect(liteAudioSrc).toContain('try { pcm = buildHitPcm(type); } catch (e0) { callback(null); return; }');
  });

  it('Lite Combo 数字与 COMBO 标签使用近 Orbitron 闭合字形，burst 描字形轮廓', () => {
    expect(liteFeedbackSrc).toContain('COMBO_DIGIT_GLYPHS');
    expect(liteFeedbackSrc).toContain('COMBO_LETTER_GLYPHS');
    expect(liteFeedbackSrc).toContain('drawComboGlyphs(');
    expect(liteFeedbackSrc).toContain('strokeOnly');
    expect(liteFeedbackSrc).toContain("drawComboGlyphs(g, 'COMBO', COMBO_LETTER_GLYPHS, false, 60");
    expect(liteFeedbackSrc).toContain('ctx, String(b.value), COMBO_DIGIT_GLYPHS, true, 86');
    expect(liteFeedbackSrc).toContain('withAlpha(Theme.accent(), 0.6), alpha, true, 2');
    expect(liteFeedbackSrc).toContain('_comboCache');
    expect(liteFeedbackSrc).toContain('var eased = 1 - (1 - prog) * (1 - prog)');
    expect(liteFeedbackSrc).toContain('var alpha = 0.7 * (1 - eased)');
    expect(liteFeedbackSrc).not.toContain('COMBO_DIGIT_SEGMENTS');
    expect(liteFeedbackSrc).not.toContain('ctx.font');
    expect(liteFeedbackSrc).not.toContain('fillText(');
    expect(liteFeedbackSrc).not.toContain('strokeText(');
  });

  it('Lite 不再给老浏览器补 canvas 文本 API，事件文字缺少 API 时跳过', () => {
    expect(liteRendererSrc).not.toContain('typeof ctx.fillText !==');
    expect(liteRendererSrc).not.toContain('typeof ctx.strokeText !==');
    expect(liteRendererSrc).not.toContain('typeof ctx.measureText !==');
    expect(liteRenderLoopSrc).toContain('game.currentText && typeof ctx.fillText ===');
  });

  it('Lite 运行时热路径保持 opaque 画布、HUD transform、对象池与离屏缓存', () => {
    expect(liteRendererSrc).toContain('alpha: false');
    expect(liteRendererSrc).toContain('desynchronized: !_liteDesyncDisabled');
    expect(liteBaseCssSrc).toContain('transition: transform 80ms linear');
    expect(liteRenderLoopSrc).toContain('_writeHudProgress(');
    expect(liteRenderLoopSrc).toContain('_hudProgressNextMs = nowMs + 66');
    expect(liteRenderLoopSrc).toContain('_toDrawAt(');
    expect(liteRenderLoopSrc).not.toContain('var np = project(');
    expect(liteFeedbackSrc).toContain('_comboCache');
    expect(liteFeedbackSrc).toContain('getTimingBarCache(Math.max(1, Math.round(w * view.dpr)))');
  });
});

describe('Lite 无感全屏', () => {
  it('复用完整版 fullscreen 工具而非另写一份判定', () => {
    expect(buildSrc).toContain("'utils/fullscreen.ts'");
    expect(buildSrc).toContain("f === 'utils/fullscreen.ts'");
    expect(buildSrc).toContain('window.__LITE_PLATFORM__');
    expect(fullscreenSrc).toContain('export function installSeamlessFullscreen');
    expect(fullscreenSrc).toContain('export function requestFullscreenOnGameplayStart');
    expect(fullscreenSrc).toContain('if (_userDismissed || getFullscreenElement()) return;');
  });

  it('启动安装监听器，开始/继续游戏在手势栈内恢复', () => {
    expect(liteInitSrc).toContain('installSeamlessFullscreen(window.__LITE_PLATFORM__ || \'web\')');
    const requests = liteGameplayFlowSrc.match(/requestFullscreenOnGameplayStart\(window\.__LITE_PLATFORM__ \|\| 'web'\)/g) || [];
    expect(requests).toHaveLength(2);
    expect(liteGameplayFlowSrc).toMatch(/function startGame\(\)[\s\S]*?requestFullscreenOnGameplayStart/);
    expect(liteGameplayFlowSrc).toMatch(/function resumeGame\(\)[\s\S]*?requestFullscreenOnGameplayStart/);
  });

  it('切换完整版前主动退出全屏，且该手势不再触发自动全屏', () => {
    expect(liteBindingsSrc).toMatch(/btn-switch-full[\s\S]*?exitSeamlessFullscreen\(\)[\s\S]*?window\.location\.href = '\.\.\/index\.html'/);
    expect(fullscreenSrc).toContain("el.id === 'btn-switch-full'");
  });
});
