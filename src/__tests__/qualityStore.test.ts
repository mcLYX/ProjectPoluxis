import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({ value: null as string | null }));

vi.mock('../utils/storage', () => ({
  safeStorage: {
    getItem: vi.fn(() => storage.value),
    setItem: vi.fn(),
  },
}));

describe('qualityStore — WebGL2 能力锁', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    storage.value = null;
  });

  it('无 WebGL2 时强制 Lite，并阻止切回 3D 档', async () => {
    vi.stubGlobal('window', { __POLUXIS_NO_WEBGL__: true });
    const { qualityStore, isQualityLockedLite } = await import('../stores/qualityStore');
    qualityStore.init();

    expect(isQualityLockedLite()).toBe(true);
    expect(qualityStore.getSnapshot().qualityMode).toBe('lite');

    qualityStore.set({ qualityMode: 'ultra', customNoteGlow: 0.9, maxFps: 30 });
    const s = qualityStore.getSnapshot();
    expect(s.qualityMode).toBe('lite');
    expect(s.customNoteGlow).toBe(0);
    expect(s.maxFps).toBe(30);
  });

  it('无 WebGL2 锁定 Lite 时仍允许调整渲染倍率', async () => {
    vi.stubGlobal('window', { __POLUXIS_NO_WEBGL__: true });
    const { qualityStore } = await import('../stores/qualityStore');
    qualityStore.init();

    qualityStore.set({ customRenderScale: 0.75 });
    expect(qualityStore.getSnapshot().customRenderScale).toBe(0.75);

    // 其它设置更新不得把倍率弹回 Lite 预设的 1.0。
    qualityStore.set({ maxFps: 30 });
    expect(qualityStore.getSnapshot().customRenderScale).toBe(0.75);
    expect(qualityStore.getSnapshot().qualityMode).toBe('lite');
  });

  it('有 WebGL2 时不锁画质', async () => {
    vi.stubGlobal('window', { __POLUXIS_NO_WEBGL__: false });
    const { qualityStore, isQualityLockedLite } = await import('../stores/qualityStore');
    qualityStore.init();
    qualityStore.set({ qualityMode: 'high' });

    expect(isQualityLockedLite()).toBe(false);
    expect(qualityStore.getSnapshot().qualityMode).toBe('high');
  });

  it('标准画质默认开启动态背景', async () => {
    vi.stubGlobal('window', { __POLUXIS_NO_WEBGL__: false });
    const { qualityStore, PRESET_VALUES } = await import('../stores/qualityStore');
    qualityStore.init();

    const s = qualityStore.getSnapshot();
    expect(s.qualityMode).toBe('standard');
    expect(s.customDynamicBackground).toBe(true);
    expect(s.customAntialias).toBe(false);
    expect(s.customNoteGlow).toBe(PRESET_VALUES.standard.customNoteGlow);
    expect(PRESET_VALUES.lite.customNoteGlow).toBe(0);
    expect(PRESET_VALUES.low.customNoteGlow).toBe(0);
    expect(PRESET_VALUES.standard.customNoteGlow).toBe(0);
    expect(PRESET_VALUES.high.customNoteGlow).toBe(0.25);
    expect(PRESET_VALUES.ultra.customNoteGlow).toBe(0.25);
  });

  it('迁移旧 customParticles 持久化字段', async () => {
    storage.value = JSON.stringify({ qualityMode: 'custom', customParticles: false });
    vi.stubGlobal('window', { __POLUXIS_NO_WEBGL__: false });
    const { qualityStore } = await import('../stores/qualityStore');
    qualityStore.init();

    expect(qualityStore.getSnapshot().customDynamicBackground).toBe(false);
  });

  it('刷新初始化时保留 Lite 已持久化的渲染倍率', async () => {
    storage.value = JSON.stringify({ qualityMode: 'lite', customRenderScale: 0.75 });
    vi.stubGlobal('window', { __POLUXIS_NO_WEBGL__: true });
    const { qualityStore } = await import('../stores/qualityStore');
    qualityStore.init();

    expect(qualityStore.getSnapshot().qualityMode).toBe('lite');
    expect(qualityStore.getSnapshot().customRenderScale).toBe(0.75);
  });
});
