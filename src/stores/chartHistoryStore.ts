import { useSyncExternalStore } from 'react';
import type { ChartData } from '../types/game';

/**
 * 编辑器「谱面修改」的撤销/重做历史（模块级单例，会话内有效，不持久化）。
 *
 * ## 覆盖范围
 * 只记录**谱面文件被修改**的操作。所有写入都经 App 的 `commitChart` 汇聚到这里；
 * DSL 规则、播放头、选中态、视图/吸附/画质、保存导出都不写 `currentChart`，
 * 因此天然不在历史里。
 *
 * ## 模型
 * `steps` 是一条线性时间线，`steps[0]` 恒为基线（打开/导入谱面时的快照）；
 * `cursor` 指向当前所处的步骤。撤销 = cursor-1，重做 = cursor+1，点列表任一项
 * = 直接跳到该步。在 cursor 之后提交新操作会丢弃 redo 分支。
 *
 * 谱面更新全是不可变的（spread / map / filter），所以每步只存**引用**，不深拷贝。
 *
 * ## 连续操作合并
 * 数值输入框每敲一个字符、颜色拖动、quick-create 每次 delta 都会提交一次。
 * 相同 `coalesceKey` 且在上一步之后 `COALESCE_WINDOW_MS` 内的提交会**替换**上一
 * 步的谱面而不新增步骤，于是一次连续输入/一次手势只占一步。
 */
export interface HistoryStep {
  id: number;
  /** i18n key，UI 渲染时才翻译。 */
  labelKey: string;
  /** 可选数量说明（如 `+3`）。 */
  detail?: string;
  /** 该步完成时的时间戳（用于合并判定与列表显示）。 */
  at: number;
  chart: ChartData;
  /** 内部用：合并键，不展示。 */
  coalesceKey?: string | null;
}

export interface ChartHistoryState {
  steps: HistoryStep[];
  cursor: number;
  /** 每次状态变化自增，供订阅方判断快照新鲜度。 */
  revision: number;
  /** 被上限裁掉的非基线步骤数（UI 可提示「更早步骤已省略」）。 */
  trimmed: number;
}

/** 最多保留的步骤数（不含基线）；超出时丢弃最早的非基线步骤。 */
export const HISTORY_LIMIT = 120;
/** 连续提交的合并时间窗。 */
export const COALESCE_WINDOW_MS = 700;

export interface CommitOptions {
  /** 合并键；相同键 + 时间窗内会并入上一步。缺省/null 表示不合并。 */
  coalesceKey?: string | null;
  /** 强制重新开始一个合并段。 */
  breakCoalesce?: boolean;
  /** 该步的附加说明。 */
  detail?: string;
}

const INITIAL: ChartHistoryState = { steps: [], cursor: -1, revision: 0, trimmed: 0 };
let state: ChartHistoryState = INITIAL;
let nextId = 1;
const listeners = new Set<() => void>();
/** 由 App 注册：把目标谱面写回 `currentChart`。store 自己不改 React state。 */
let applyHandler: ((chart: ChartData) => void) | null = null;

function emit(): void {
  for (const l of listeners) l();
}

function setState(next: ChartHistoryState): void {
  state = next;
  emit();
}

function baseline(chart: ChartData, labelKey = 'editor.historyBaseline'): HistoryStep {
  return { id: nextId++, labelKey, at: Date.now(), chart };
}

export const chartHistoryStore = {
  getSnapshot: (): ChartHistoryState => state,
  subscribe: (cb: () => void): (() => void) => {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  },

  /** App 注册谱面回写器；卸载时传 null 清除。 */
  setApplyHandler(handler: ((chart: ChartData) => void) | null): void {
    applyHandler = handler;
  },

  /** 换谱面 / 导入整份谱面：重置为新基线，不能撤销到上一张谱面。 */
  reset(chart: ChartData, labelKey?: string): void {
    setState({
      steps: [baseline(chart, labelKey)],
      cursor: 0,
      revision: state.revision + 1,
      trimmed: 0,
    });
  },

  /** 清空历史并把当前谱面设为新基线。 */
  clear(chart: ChartData): void {
    chartHistoryStore.reset(chart, 'editor.historyCleared');
  },

  /** 记录一次谱面修改。`next` 是修改后的完整谱面。 */
  commit(next: ChartData, labelKey: string, opts: CommitOptions = {}): void {
    if (state.steps.length === 0) {
      // 兜底：App 会在进入编辑器时 reset(prev)。若仍为空，只能把当前谱面作为基线。
      chartHistoryStore.reset(next);
      return;
    }
    const at = Date.now();
    const kept = state.steps.slice(0, state.cursor + 1);
    const last = kept[kept.length - 1];
    const canCoalesce = !opts.breakCoalesce && !!opts.coalesceKey && kept.length > 1 &&
      last.coalesceKey === opts.coalesceKey && at - last.at <= COALESCE_WINDOW_MS &&
      state.cursor === state.steps.length - 1;

    let steps: HistoryStep[];
    if (canCoalesce) {
      steps = [...kept.slice(0, -1), {
        ...last,
        chart: next,
        at,
        ...(opts.detail ? { detail: opts.detail } : {}),
      }];
    } else {
      steps = [...kept, {
        id: nextId++, labelKey, at, chart: next,
        coalesceKey: opts.coalesceKey ?? null,
        ...(opts.detail ? { detail: opts.detail } : {}),
      }];
    }

    // 超出上限：丢最早的非基线步骤，基线恒在 index 0。
    let trimmed = state.trimmed;
    while (steps.length - 1 > HISTORY_LIMIT) {
      steps.splice(1, 1);
      trimmed += 1;
    }
    setState({ steps, cursor: steps.length - 1, revision: state.revision + 1, trimmed });
  },

  /** 跳转到任意步骤（撤销/重做/点列表都走这里）。 */
  jumpTo(index: number): void {
    const target = Math.max(0, Math.min(state.steps.length - 1, index));
    if (target === state.cursor || state.steps.length === 0) return;
    setState({ ...state, cursor: target, revision: state.revision + 1 });
    const step = state.steps[target];
    if (step) applyHandler?.(step.chart);
  },

  undo(): void { this.jumpTo(state.cursor - 1); },
  redo(): void { this.jumpTo(state.cursor + 1); },
  canUndo(): boolean { return state.cursor > 0; },
  canRedo(): boolean { return state.cursor < state.steps.length - 1; },
};

/** 订阅组件：只有历史面板使用，避免把逐帧/逐次提交扩散到整个编辑器。 */
export function useChartHistory(): ChartHistoryState {
  return useSyncExternalStore(chartHistoryStore.subscribe, chartHistoryStore.getSnapshot);
}
