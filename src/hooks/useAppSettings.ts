import { useCallback, useEffect, useRef, useState } from 'react';
import { globalAudio } from '../audio/AudioManager';
import { getSkin, loadSkinImages, loadSkinTextures } from '../data/skinStore';
import type { SkinImageSet, SkinTextureSet } from '../types/game';
import { safeStorage } from '../utils/storage';

export const DEFAULT_SETTINGS = {
  speedMultiplier: 1.0,
  audioOffsetMs: 0,
  projectionLeadMs: 500,
  noteRenderDistance: 70,
  noteSizeScale: 1.0,
  musicVolume: 0.8,
  effectVolume: 0.5,
  compatMode: true,
  fullSynthAudio: false,
  disableExtraContent: false,
  selectedSkinId: null as string | null,
  defaultSkinInnerEnabled: true,
  defaultSkinOuterEnabled: false,
  defaultSkinOuterWidth: 0.05,
  defaultSkinOuterColor: '#22d3ee',
  defaultSkinOuterAlpha: 1,
  defaultSkinJudgeWidth: 0.01,
};

export function loadSettings(): typeof DEFAULT_SETTINGS {
  try {
    const saved = safeStorage.getItem('poluxis-settings');
    if (!saved) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(saved);
    const result: typeof DEFAULT_SETTINGS = { ...DEFAULT_SETTINGS };
    const r = result as Record<keyof typeof DEFAULT_SETTINGS, unknown>;
    for (const k of Object.keys(result) as Array<keyof typeof DEFAULT_SETTINGS>) {
      const val = parsed[k];
      if (typeof val === 'undefined') continue;
      const def = r[k];
      if (def === null || typeof val === typeof def) {
        r[k] = val;
      }
    }
    return result;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * 保存 App 负责的设置。与 `qualityStore` 共用 `poluxis-settings`，采用读-改-写以保留画质字段。
 */
export function saveSettings(settings: typeof DEFAULT_SETTINGS) {
  try {
    const raw = safeStorage.getItem('poluxis-settings');
    let base: Record<string, unknown> = {};
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') base = parsed as Record<string, unknown>;
    }
    const src = settings as unknown as Record<string, unknown>;
    for (const k of Object.keys(src)) base[k] = src[k];
    safeStorage.setItem('poluxis-settings', JSON.stringify(base));
  } catch { /* ignore quota / private mode errors */ }
}

export function useAppSettings(gameState: 'menu' | 'playing' | 'paused' | 'editor', qualityMode: string) {
  const [initialSettings] = useState(loadSettings);
  const [speedMultiplier, setSpeedMultiplier] = useState(initialSettings.speedMultiplier);
  const [audioOffsetMs, setAudioOffsetMs] = useState(initialSettings.audioOffsetMs);
  const [compatMode, setCompatMode] = useState(initialSettings.compatMode);
  const [fullSynthAudio, setFullSynthAudio] = useState(initialSettings.fullSynthAudio);
  const [disableExtraContent, setDisableExtraContent] = useState(initialSettings.disableExtraContent);
  const [projectionLeadMs, setProjectionLeadMs] = useState(initialSettings.projectionLeadMs);
  const [noteRenderDistance, setNoteRenderDistance] = useState(initialSettings.noteRenderDistance);
  const [noteSizeScale, setNoteSizeScale] = useState(initialSettings.noteSizeScale);
  const [musicVolume, setMusicVolume] = useState(initialSettings.musicVolume);
  const [effectVolume, setEffectVolume] = useState(initialSettings.effectVolume);
  const [selectedSkinId, setSelectedSkinId] = useState<string | null>(initialSettings.selectedSkinId);
  const [skinTextures, setSkinTextures] = useState<SkinTextureSet | null>(null);
  const [skinImages, setSkinImages] = useState<SkinImageSet | null>(null);
  const [defaultSkinInnerEnabled, setDefaultSkinInnerEnabled] = useState(initialSettings.defaultSkinInnerEnabled);
  const [defaultSkinOuterEnabled, setDefaultSkinOuterEnabled] = useState(initialSettings.defaultSkinOuterEnabled);
  const [defaultSkinOuterWidth, setDefaultSkinOuterWidth] = useState(initialSettings.defaultSkinOuterWidth);
  const [defaultSkinOuterColor, setDefaultSkinOuterColor] = useState(initialSettings.defaultSkinOuterColor);
  const [defaultSkinOuterAlpha, setDefaultSkinOuterAlpha] = useState(initialSettings.defaultSkinOuterAlpha);
  const [defaultSkinJudgeWidth, setDefaultSkinJudgeWidth] = useState(initialSettings.defaultSkinJudgeWidth);

  useEffect(() => {
    globalAudio.setCompatMode(compatMode);
  }, [compatMode]);

  useEffect(() => {
    globalAudio.setSynthQuality(fullSynthAudio ? 'full' : 'chiptune');
  }, [fullSynthAudio]);

  const isFirstSettingsRender = useRef(true);
  useEffect(() => {
    if (isFirstSettingsRender.current) {
      isFirstSettingsRender.current = false;
      return;
    }
    saveSettings({
      speedMultiplier, audioOffsetMs, projectionLeadMs, noteRenderDistance,
      noteSizeScale, musicVolume, effectVolume, compatMode, fullSynthAudio, disableExtraContent,
      selectedSkinId, defaultSkinInnerEnabled, defaultSkinOuterEnabled, defaultSkinOuterWidth, defaultSkinOuterColor, defaultSkinOuterAlpha, defaultSkinJudgeWidth,
    });
  }, [
    speedMultiplier, audioOffsetMs, projectionLeadMs, noteRenderDistance,
    noteSizeScale, musicVolume, effectVolume, compatMode, fullSynthAudio, disableExtraContent,
    selectedSkinId, defaultSkinInnerEnabled, defaultSkinOuterEnabled, defaultSkinOuterWidth,
    defaultSkinOuterColor, defaultSkinOuterAlpha, defaultSkinJudgeWidth,
  ]);

  const skinLoadRef = useRef<{ key: string; token: number; promise: Promise<void> }>({ key: '', token: 0, promise: Promise.resolve() });
  const ensureSkinAssets = useCallback((lite: boolean): Promise<void> => {
    const key = `${selectedSkinId ?? ''}|${lite ? '2d' : '3d'}`;
    const cached = skinLoadRef.current;
    if (cached.key === key) return cached.promise;
    const token = cached.token + 1;
    const promise = (async () => {
      if (!selectedSkinId) {
        setSkinTextures(null);
        setSkinImages(null);
        return;
      }
      const meta = await getSkin(selectedSkinId);
      if (token !== skinLoadRef.current.token) return;
      if (lite) {
        const imgs = await loadSkinImages(meta);
        if (token !== skinLoadRef.current.token) return;
        setSkinImages(imgs);
        setSkinTextures(null);
      } else {
        const tex = await loadSkinTextures(meta);
        if (token !== skinLoadRef.current.token) return;
        setSkinTextures(tex);
        setSkinImages(null);
      }
    })();
    skinLoadRef.current = { key, token, promise };
    return promise;
  }, [selectedSkinId]);

  useEffect(() => {
    if (gameState === 'menu') return;
    void ensureSkinAssets(qualityMode === 'lite');
  }, [gameState, qualityMode, ensureSkinAssets]);

  return {
    speedMultiplier, setSpeedMultiplier,
    audioOffsetMs, setAudioOffsetMs,
    compatMode, setCompatMode,
    fullSynthAudio, setFullSynthAudio,
    disableExtraContent, setDisableExtraContent,
    projectionLeadMs, setProjectionLeadMs,
    noteRenderDistance, setNoteRenderDistance,
    noteSizeScale, setNoteSizeScale,
    musicVolume, setMusicVolume,
    effectVolume, setEffectVolume,
    selectedSkinId, setSelectedSkinId,
    skinTextures, skinImages, ensureSkinAssets,
    defaultSkinInnerEnabled, setDefaultSkinInnerEnabled,
    defaultSkinOuterEnabled, setDefaultSkinOuterEnabled,
    defaultSkinOuterWidth, setDefaultSkinOuterWidth,
    defaultSkinOuterColor, setDefaultSkinOuterColor,
    defaultSkinOuterAlpha, setDefaultSkinOuterAlpha,
    defaultSkinJudgeWidth, setDefaultSkinJudgeWidth,
  };
}
