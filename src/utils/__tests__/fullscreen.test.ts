import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectChromeAutoFullscreenEligible } from '../fullscreen';

const base = {
  platformName: 'web',
  isCapacitorNative: false,
  isStandalonePwa: false,
  fullscreenEnabled: true,
  hasRequestFullscreen: true,
  userAgent: '',
  maxTouchPoints: 0,
  coarsePointer: false,
};

describe('detectChromeAutoFullscreenEligible', () => {
  it('enables auto fullscreen on Android Chrome mobile browsers', () => {
    expect(
      detectChromeAutoFullscreenEligible({
        ...base,
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        maxTouchPoints: 5,
        coarsePointer: true,
      }),
    ).toBe(true);
  });

  it('enables auto fullscreen on Chrome tablets with desktop UA and coarse touch pointer', () => {
    expect(
      detectChromeAutoFullscreenEligible({
        ...base,
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        brands: [{ brand: 'Google Chrome', version: '131' }],
        maxTouchPoints: 10,
        coarsePointer: true,
      }),
    ).toBe(true);
  });

  it('does not trigger on desktop mouse Chrome', () => {
    expect(
      detectChromeAutoFullscreenEligible({
        ...base,
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        brands: [{ brand: 'Google Chrome', version: '131' }],
        maxTouchPoints: 0,
        coarsePointer: false,
      }),
    ).toBe(false);
  });

  it('respects an explicit fullscreen dismissal when gameplay starts', () => {
    const source = readFileSync(new URL('../fullscreen.ts', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n');
    expect(source).toContain('if (_userDismissed || getFullscreenElement()) return;');
    expect(source).not.toContain('requestFullscreenOnGameplayStart(platformName: string): void {\n  if (!isAutoFullscreenSupported(platformName)) return;\n  _userDismissed = false;');
  });

  it('keeps one-shot menu fullscreen but closes it before version switches', () => {
    const source = readFileSync(new URL('../fullscreen.ts', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n');
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const accountMenu = readFileSync(new URL('../../components/AccountMenu.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const dropdown = readFileSync(new URL('../../components/GlassDropdown.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

    expect(source).toContain("document.addEventListener('pointerdown', onUserGesture");
    expect(source).toContain("document.addEventListener('click', onUserGesture");
    expect(source).toContain("if (_userDismissed || getFullscreenElement()) return;");
    expect(source).toContain('nofullscreen=1');
    expect(source).toContain('export function exitSeamlessFullscreen');
    expect(source).toContain("el.id === 'btn-switch-full'");
    expect(source).toContain("getAttribute('data-no-seamless-fullscreen') === '1'");
    expect(app).toMatch(/handleSongSelectSwitchLite[\s\S]*?exitSeamlessFullscreen\(\)[\s\S]*?window\.location\.href/);
    expect(accountMenu).toContain('noSeamlessFullscreen: true');
    expect(dropdown).toContain("'data-no-seamless-fullscreen': '1'");
  });

  it('skips PWA standalone, Capacitor native, Toy platform, Firefox, and iOS Safari', () => {
    const androidChrome = {
      ...base,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
      coarsePointer: true,
    };
    expect(detectChromeAutoFullscreenEligible({ ...androidChrome, isStandalonePwa: true })).toBe(false);
    expect(detectChromeAutoFullscreenEligible({ ...androidChrome, isCapacitorNative: true })).toBe(false);
    expect(detectChromeAutoFullscreenEligible({ ...androidChrome, platformName: 'toy' })).toBe(false);
    expect(
      detectChromeAutoFullscreenEligible({
        ...base,
        userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0',
        maxTouchPoints: 5,
        coarsePointer: true,
      }),
    ).toBe(false);
    expect(
      detectChromeAutoFullscreenEligible({
        ...base,
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        maxTouchPoints: 5,
        coarsePointer: true,
      }),
    ).toBe(false);
  });
});
