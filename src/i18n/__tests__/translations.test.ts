import { describe, expect, it } from 'vitest';
import { translations } from '../translations';

describe('translations', () => {
  it('keeps zh/en/ja key sets identical', () => {
    const en = Object.keys(translations.en).sort();
    expect(Object.keys(translations.zh).sort()).toEqual(en);
    expect(Object.keys(translations.ja).sort()).toEqual(en);
  });

  it('keeps every translation value non-empty', () => {
    for (const [lang, dict] of Object.entries(translations)) {
      for (const [key, raw] of Object.entries(dict)) {
        expect(String(raw).trim(), `${lang}.${key}`).not.toBe('');
      }
    }
  });
});
