import type * as THREE from 'three';
import { useCallback, useEffect, useRef, useState } from 'react';
import { globalAudio } from '../audio/AudioManager';
import { getSkin, loadSkinImages, loadSkinTextures } from '../data/skinStore';
import { getSettingSetter, useSetting } from '../stores/settingsStore';
import type { SkinImageSet, SkinTextureSet } from '../types/game';

export { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../stores/settingsStore';

export function useAppSettings(gameState: 'menu' | 'playing' | 'paused' | 'editor', qualityMode: string) {
  const speedMultiplier = useSetting('speedMultiplier');
  const setSpeedMultiplier = getSettingSetter('speedMultiplier');
  const audioOffsetMs = useSetting('audioOffsetMs');
  const setAudioOffsetMs = getSettingSetter('audioOffsetMs');
  const compatMode = useSetting('compatMode');
  const setCompatMode = getSettingSetter('compatMode');
  const fullSynthAudio = useSetting('fullSynthAudio');
  const setFullSynthAudio = getSettingSetter('fullSynthAudio');
  const disableExtraContent = useSetting('disableExtraContent');
  const setDisableExtraContent = getSettingSetter('disableExtraContent');
  const projectionLeadMs = useSetting('projectionLeadMs');
  const setProjectionLeadMs = getSettingSetter('projectionLeadMs');
  const noteRenderDistance = useSetting('noteRenderDistance');
  const setNoteRenderDistance = getSettingSetter('noteRenderDistance');
  const noteSizeScale = useSetting('noteSizeScale');
  const setNoteSizeScale = getSettingSetter('noteSizeScale');
  const musicVolume = useSetting('musicVolume');
  const setMusicVolume = getSettingSetter('musicVolume');
  const effectVolume = useSetting('effectVolume');
  const setEffectVolume = getSettingSetter('effectVolume');
  const selectedSkinId = useSetting('selectedSkinId');
  const setSelectedSkinId = getSettingSetter('selectedSkinId');
  const defaultSkinInnerEnabled = useSetting('defaultSkinInnerEnabled');
  const setDefaultSkinInnerEnabled = getSettingSetter('defaultSkinInnerEnabled');
  const defaultSkinOuterEnabled = useSetting('defaultSkinOuterEnabled');
  const setDefaultSkinOuterEnabled = getSettingSetter('defaultSkinOuterEnabled');
  const defaultSkinOuterWidth = useSetting('defaultSkinOuterWidth');
  const setDefaultSkinOuterWidth = getSettingSetter('defaultSkinOuterWidth');
  const defaultSkinOuterColor = useSetting('defaultSkinOuterColor');
  const setDefaultSkinOuterColor = getSettingSetter('defaultSkinOuterColor');
  const defaultSkinOuterAlpha = useSetting('defaultSkinOuterAlpha');
  const setDefaultSkinOuterAlpha = getSettingSetter('defaultSkinOuterAlpha');
  const defaultSkinJudgeWidth = useSetting('defaultSkinJudgeWidth');
  const setDefaultSkinJudgeWidth = getSettingSetter('defaultSkinJudgeWidth');

  const [skinTextures, setSkinTextures] = useState<SkinTextureSet | null>(null);
  const [skinImages, setSkinImages] = useState<SkinImageSet | null>(null);

  useEffect(() => {
    globalAudio.setCompatMode(compatMode);
  }, [compatMode]);

  useEffect(() => {
    globalAudio.setSynthQuality(fullSynthAudio ? 'full' : 'chiptune');
  }, [fullSynthAudio]);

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

  // 皮肤贴图生命周期由加载方（App/useAppSettings）统一释放，
  // 避免 GameCanvas 卸载重挂时误释放仍在使用的缓存贴图。
  const prevSkinTexRef = useRef<SkinTextureSet | null>(null);
  useEffect(() => {
    const prev = prevSkinTexRef.current;
    prevSkinTexRef.current = skinTextures;
    if (prev && prev !== skinTextures) {
      (Object.values(prev) as (THREE.Texture | undefined)[]).forEach((t) => t?.dispose?.());
    }
  }, [skinTextures]);
  useEffect(() => () => {
    const cur = prevSkinTexRef.current;
    if (cur) {
      (Object.values(cur) as (THREE.Texture | undefined)[]).forEach((t) => t?.dispose?.());
    }
  }, []);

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
