import { describe, expect, it } from 'vitest';
import {
  formatEnvironmentReport,
  parseBrowserAndOs,
  type EnvironmentInfo,
} from '../environmentInfo';

describe('parseBrowserAndOs', () => {
  it('parses Windows Chrome and prefers userAgentData brand when present', () => {
    const res = parseBrowserAndOs(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      {
        uaData: {
          platform: 'Windows',
          brands: [
            { brand: 'Not/A)Brand', version: '8' },
            { brand: 'Chromium', version: '131' },
            { brand: 'Google Chrome', version: '131' },
          ],
        },
      },
    );
    expect(res.os).toBe('Windows 10/11');
    expect(res.browser).toBe('Chrome 131');
  });

  it('distinguishes Edge, Firefox, Safari, Android WebView, and HarmonyOS ArkWeb', () => {
    expect(
      parseBrowserAndOs(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36 Edg/130.0.2849.68',
      ),
    ).toEqual({ os: 'Windows 10/11', browser: 'Edge 130.0' });

    expect(
      parseBrowserAndOs(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      ),
    ).toEqual({ os: 'macOS 10.15.7', browser: 'Safari 17.5' });

    expect(
      parseBrowserAndOs(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.0.0 Mobile Safari/537.36',
      ),
    ).toEqual({ os: 'Android 14', browser: 'Android WebView 128.0' });

    expect(
      parseBrowserAndOs(
        'Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1.6.1 Mobile',
      ),
    ).toEqual({ os: 'OpenHarmony 5.0', browser: 'ArkWeb 4.1' });
  });

  it('detects iPadOS disguised as MacIntel with touch points', () => {
    const res = parseBrowserAndOs(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
      { platform: 'MacIntel', maxTouchPoints: 5 },
    );
    expect(res.os).toBe('iPadOS');
    expect(res.browser).toBe('Safari 17.4');
  });
});

describe('formatEnvironmentReport', () => {
  it('formats a compact multi-line diagnostic report including UA', () => {
    const sample: EnvironmentInfo = {
      appVersion: '0.0.5',
      runtimeMode: 'PWA',
      language: 'zh',
      os: 'Windows 10/11',
      browser: 'Chrome 131',
      viewport: '1280 × 720',
      screen: '1920 × 1080',
      dpr: 1.5,
      maxTouchPoints: 0,
      coarsePointer: false,
      rendererBackend: 'Three.js (WebGL2)',
      qualityMode: 'high',
      qualityLockedLite: false,
      renderScale: 1,
      maxFps: 120,
      webglApi: 'WebGL2',
      gpuRenderer: 'ANGLE (NVIDIA GeForce RTX 4060)',
      audioState: 'running',
      audioSampleRate: 48000,
      audioBaseLatencyMs: 5.3,
      audioOutputLatencyMs: 12,
      cpuCores: 16,
      deviceMemoryGb: 8,
      hasLocalStorage: true,
      hasIndexedDB: true,
      hasServiceWorker: true,
      userAgent: 'TestUA/1.0',
    };
    const report = formatEnvironmentReport(sample);
    expect(report).toContain('Project:Poluxis v0.0.5 (PWA, lang=zh)');
    expect(report).toContain('OS / Browser: Windows 10/11 / Chrome 131');
    expect(report).toContain('Graphics: WebGL2 | ANGLE (NVIDIA GeForce RTX 4060)');
    expect(report).toContain('Audio: running, 48000Hz, base 5.3ms, out 12ms');
    expect(report).toContain('UA: TestUA/1.0');
  });
});
