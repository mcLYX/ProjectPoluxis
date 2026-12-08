export type EditorTool = 'select' | 'place-tap' | 'place-touch' | 'place-slide' | 'quick-create';

export interface BatchSelection {
  startBeat: number | null;
  endBeat: number | null;
}

/** 2D 编辑器框选合并方式（仅多选模式下生效）。 */
export type MarqueeMode = 'normal' | 'add' | 'subtract' | 'intersect';

export type { BatchOp } from '../../utils/batchOps';
export type { QuickCreateDelta } from '../../systems/quickCreate';
