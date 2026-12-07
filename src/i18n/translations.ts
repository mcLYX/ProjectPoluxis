import { zh } from './locales/zh';
import { en } from './locales/en';
import { ja } from './locales/ja';

export type Lang = 'zh' | 'en' | 'ja';

// Translation keys. Keys should stay in parity across zh / en / ja.
type Dict = Record<string, string>;
interface AllDicts {
  zh: Dict;
  en: Dict;
  ja: Dict;
}

export const translations: AllDicts = {
  zh,
  en,
  ja,
};

export type TranslationKey = keyof typeof translations.en;
