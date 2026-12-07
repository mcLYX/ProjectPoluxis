export type EditorTool = 'select' | 'place-tap' | 'place-touch' | 'place-slide' | 'quick-create';

export interface BatchSelection {
  startBeat: number | null;
  endBeat: number | null;
}

/** 2D 编辑器框选合并方式（仅多选模式下生效）。 */
export type MarqueeMode = 'normal' | 'add' | 'subtract' | 'intersect';

export type { BatchOp } from '../../utils/batchOps';

export interface QuickCreateDelta {
  /** Tap to create (single note). */
  taps?: Array<{ beat: number; x: number; y: number }>;
  /** Touches to create (touch stream, one note per grid position). */
  touches?: Array<{ beat: number; x: number; y: number }>;
  /** Slide to create (one slide note, with beat-snapped head + nodes). */
  slides?: Array<{
    headBeat: number; headX: number; headY: number;
    nodes: Array<{ beat: number; x: number; y: number }>;
  }>;
  /** When true, the caller should not select any newly-created notes nor pop
   *  the floating edit panel (the user is mid-gesture / "playing through"). */
  suppressSelection?: boolean;
}
