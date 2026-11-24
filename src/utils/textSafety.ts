import type { GamePlatform } from '../platform/adapter';

/**
 * 保存前的文本安全收口。
 *
 * - 公开 Web 构建的平台适配器恒返回 safe；这里只是统一调用点。
 * - Toy 构建走宿主 `toy.checkInputSafety({ text, scene })`。
 * - 审核失败 / 调用失败一律 fail-closed，避免违规文本落库。
 *
 * `scene` 用稳定英文标识，便于平台侧区分字段；只允许 `[A-Za-z0-9_.:-]`。
 */
export interface TextSafetyField {
  text: string;
  scene: string;
  /** 出错提示里展示的字段名（可读，不发给平台）。 */
  label?: string;
}

export interface TextSafetyCheckResult {
  safe: boolean;
  reason?: string;
}

export const TEXT_SAFETY_SCENES = {
  albumName: 'album_name',
  songTitle: 'song_title',
  artist: 'artist',
  difficulty: 'difficulty',
  chartTitle: 'chart_title',
  chartArtist: 'chart_artist',
  chartDifficulty: 'chart_difficulty',
  eventText: 'event_text',
  triggerText: 'trigger_text',
  layerName: 'layer_name',
  editorDsl: 'editor_dsl',
  skinName: 'skin_name',
  skinAuthor: 'skin_author',
  serverLabel: 'server_label',
  serverUrl: 'server_url',
} as const;

const safetyCache = new Map<string, { at: number; result: TextSafetyCheckResult }>();
const SAFETY_TTL_MS = 60_000;

/** 一次保存里同一段文本只审一次；短时缓存避免同一字段反复触发 RPC。 */
export async function checkTextsSafe(
  platform: GamePlatform | null | undefined,
  fields: TextSafetyField[],
): Promise<TextSafetyCheckResult> {
  if (!platform) return { safe: true };
  const seen = new Set<string>();
  const now = Date.now();
  for (const field of fields) {
    const text = field.text == null ? '' : String(field.text);
    if (!text.trim()) continue;
    const key = `${platform.name}\u0000${field.scene}\u0000${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cached = safetyCache.get(key);
    let result: TextSafetyCheckResult;
    if (cached && now - cached.at < SAFETY_TTL_MS) {
      result = cached.result;
    } else {
      try {
        result = await platform.checkTextSafety(text, field.scene);
      } catch {
        return { safe: false, reason: '内容安全审核失败，请稍后重试' };
      }
      /* 调用失败不缓存；通过 / 明确拒绝都缓存，减少重复字段的 RPC。 */
      if (!result?.reason || result.reason.indexOf('失败') < 0) {
        safetyCache.set(key, { at: Date.now(), result });
        if (safetyCache.size > 300) {
          const oldest = safetyCache.keys().next().value;
          if (oldest != null) safetyCache.delete(oldest);
        }
      }
    }
    if (!result || !result.safe) {
      const label = field.label ? `${field.label}：` : '';
      return {
        safe: false,
        reason: result?.reason ? `${label}${result.reason}` : `${label}内容安全审核未通过，请修改后重试`,
      };
    }
  }
  return { safe: true };
}

type LooseRecord = Record<string, unknown>;

function pushIfText(out: TextSafetyField[], value: unknown, scene: string, label: string): void {
  if (typeof value === 'string' && value.trim()) out.push({ text: value, scene, label });
}

/** 收集谱面中会被保存/导出的自由文本。 */
export function chartTextFields(chart: unknown): TextSafetyField[] {
  const out: TextSafetyField[] = [];
  const c = (chart && typeof chart === 'object' ? chart : {}) as LooseRecord;
  const meta = (c.metadata && typeof c.metadata === 'object' ? c.metadata : {}) as LooseRecord;
  pushIfText(out, meta.title, TEXT_SAFETY_SCENES.chartTitle, '曲名');
  pushIfText(out, meta.artist, TEXT_SAFETY_SCENES.chartArtist, '作者');
  pushIfText(out, meta.difficulty, TEXT_SAFETY_SCENES.chartDifficulty, '难度名');
  pushIfText(out, meta.jacket, TEXT_SAFETY_SCENES.chartTitle, '封面路径');

  const events = Array.isArray(c.events) ? c.events : [];
  for (let i = 0; i < events.length; i++) {
    const e = (events[i] && typeof events[i] === 'object' ? events[i] : {}) as LooseRecord;
    pushIfText(out, e.text, TEXT_SAFETY_SCENES.eventText, '事件文本');
    const actions = Array.isArray(e.actions) ? e.actions : [];
    for (let j = 0; j < actions.length; j++) {
      const a = (actions[j] && typeof actions[j] === 'object' ? actions[j] : {}) as LooseRecord;
      pushIfText(out, a.value, TEXT_SAFETY_SCENES.triggerText, '触发器文本');
    }
  }

  const layers = Array.isArray(c.layers) ? c.layers : [];
  for (let i = 0; i < layers.length; i++) {
    const l = (layers[i] && typeof layers[i] === 'object' ? layers[i] : {}) as LooseRecord;
    pushIfText(out, l.name, TEXT_SAFETY_SCENES.layerName, '图层名');
  }
  return out;
}

/** 单字段快捷入口。 */
export function checkTextSafe(
  platform: GamePlatform | null | undefined,
  text: string,
  scene: string,
  label?: string,
): Promise<TextSafetyCheckResult> {
  return checkTextsSafe(platform, [{ text, scene, label }]);
}
