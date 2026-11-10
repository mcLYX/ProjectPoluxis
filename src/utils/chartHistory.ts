import type { ChartData } from '../types/game';

/**
 * 编辑器撤销/重做的纯逻辑层（与 React / store 无关，便于单测）。
 *
 * 只处理「谱面文件被修改」的操作：所有写入都汇聚到 App 的 `commitChart`，
 * DSL、播放头、选中态、视图/吸附/画质等不写 `currentChart`，天然不进历史。
 */

/** VCE 通过 `onUpdateChart` 可选传入的语义标注（与 App 的提交选项同形）。 */
export interface ChartUpdateOptions {
  labelKey?: string;
  coalesceKey?: string | null;
  reset?: boolean;
}

/** 一步历史的语义标签（存 i18n key，UI 渲染时再翻译）。 */
export interface ChartEditInfo {
  labelKey: string;
  /** 相同 key + 短时间窗内的连续提交合并成一步；null = 永不合并。 */
  coalesceKey: string | null;
  /** 附加的数量说明（如 `+3` / `−2`），让历史列表能分辨同类操作。 */
  detail?: string;
}

/**
 * 由 prev/next 的字段差异推断这一步做了什么。
 *
 * 编辑器所有写入都是不可变更新（spread / map / filter），因此**引用比较**即可
 * 判断是否变化，无需深比较；再结合数量变化区分「新增 / 删除 / 改属性」。
 * `next` 是浅合并后的完整谱面（App 的 `onUpdateChart` 语义）。
 */
export function inferChartEdit(prev: ChartData, next: ChartData): ChartEditInfo | null {
  // 顶层字段引用全相同 = 谱面没变（浅合并可能每次都造新对象，但内容等价）。
  // 这类重复提交（onBlur 二次提交、防抖复检）不该污染历史。
  const noChange = prev.notes === next.notes && prev.events === next.events &&
    prev.layers === next.layers && prev.metadata === next.metadata &&
    prev.speedEvents === next.speedEvents;
  if (noChange) return null;

  if (prev.notes !== next.notes) {
    const diff = next.notes.length - prev.notes.length;
    if (diff > 0) {
      return { labelKey: 'editor.historyAddNote', coalesceKey: null, detail: `+${diff}` };
    }
    if (diff < 0) {
      return { labelKey: 'editor.historyDeleteNote', coalesceKey: null, detail: `${diff}` };
    }
    // 数量不变：改音符属性（位置 / 拍数 / 类型 / 子节点 / 批量翻转…）。
    // 数值输入框每敲一个字符都会提交一次，故允许合并。
    return { labelKey: 'editor.historyEditNote', coalesceKey: 'note-prop' };
  }
  if (prev.events !== next.events || prev.speedEvents !== next.speedEvents) {
    const diff = (next.events?.length ?? 0) - (prev.events?.length ?? 0);
    return {
      labelKey: 'editor.historyEditEvent',
      coalesceKey: 'event-prop',
      ...(diff !== 0 ? { detail: diff > 0 ? `+${diff}` : `${diff}` } : {}),
    };
  }
  if (prev.layers !== next.layers) {
    const diff = (next.layers?.length ?? 0) - (prev.layers?.length ?? 0);
    return {
      labelKey: 'editor.historyEditLayer',
      coalesceKey: 'layer-prop',
      ...(diff !== 0 ? { detail: diff > 0 ? `+${diff}` : `${diff}` } : {}),
    };
  }
  if (prev.metadata !== next.metadata) {
    return { labelKey: 'editor.historyEditMeta', coalesceKey: 'meta-prop' };
  }
  return { labelKey: 'editor.historyEdit', coalesceKey: 'chart-prop' };
}

/**
 * 撤销/重做后过滤掉谱面里已不存在的选中 id（头节点或 `head#i` 子节点）。
 * 不做过滤的话，选中框 / 贴身编辑条会指向被撤销掉的音符。
 */
export function filterValidSelectionIds(chart: ChartData, ids: readonly string[]): string[] {
  if (ids.length === 0) return [];
  const byId = new Map<string, ChartData['notes'][number]>();
  for (const n of chart.notes) byId.set(n.id, n);
  return ids.filter((id) => {
    const hash = id.indexOf('#');
    if (hash < 0) return byId.has(id);
    const head = byId.get(id.slice(0, hash));
    if (!head) return false;
    const idx = Number(id.slice(hash + 1)) - 1;
    return Number.isInteger(idx) && idx >= 0 && idx < (head.nodes?.length ?? 0);
  });
}

/** 把浮窗坐标夹进视口（防止布局持久化后窗口变小导致浮窗跑到屏幕外）。 */
export function clampFloatingPos(
  x: number,
  y: number,
  viewportW: number,
  viewportH: number,
  width = 320,
  height = 240,
): { x: number; y: number } {
  const maxX = Math.max(0, viewportW - Math.min(width, viewportW * 0.5) - 8);
  const maxY = Math.max(0, viewportH - Math.min(height, viewportH * 0.4) - 8);
  return {
    x: Math.min(maxX, Math.max(8, x)),
    y: Math.min(maxY, Math.max(8, y)),
  };
}
