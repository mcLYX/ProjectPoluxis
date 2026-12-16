import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { EditorTool, MarqueeMode } from '../components/VisualChartEditor';
import { chartHistoryStore } from '../stores/chartHistoryStore';

type AppGameState = 'menu' | 'playing' | 'paused' | 'editor';

export interface EditorShortcuts {
  editorTool: EditorTool;
  setEditorTool: Dispatch<SetStateAction<EditorTool>>;
  editorToolRef: MutableRefObject<EditorTool>;
  isMultiSelect: boolean;
  setIsMultiSelect: Dispatch<SetStateAction<boolean>>;
  marqueeMode: MarqueeMode;
  setMarqueeMode: Dispatch<SetStateAction<MarqueeMode>>;
  ctrlHeld: boolean;
  setCtrlHeld: Dispatch<SetStateAction<boolean>>;
  effectiveMultiSelect: boolean;
  effectiveEditorTool: EditorTool;
}

/** 编辑器工具快捷键、临时多选与框选模式收敛。 */
export function useEditorShortcuts(
  gameState: AppGameState,
  selectedNoteIds: string[],
): EditorShortcuts {
  const [editorTool, setEditorTool] = useState<EditorTool>('select');
  const editorToolRef = useRef<EditorTool>('select');
  useEffect(() => { editorToolRef.current = editorTool; }, [editorTool]);

  const [isMultiSelect, setIsMultiSelect] = useState(false);
  const [marqueeMode, setMarqueeMode] = useState<MarqueeMode>('normal');
  const [ctrlHeld, setCtrlHeld] = useState(false);

  const effectiveMultiSelect = ctrlHeld ? !isMultiSelect : isMultiSelect;
  const effectiveEditorTool: EditorTool = ctrlHeld && !isMultiSelect ? 'select' : editorTool;

  useEffect(() => {
    if (gameState !== 'editor') return;
    let lastRTime = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;

      if (e.key === 'Control') {
        setCtrlHeld(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) chartHistoryStore.redo();
          else chartHistoryStore.undo();
          return;
        }
        if (k === 'y') {
          e.preventDefault();
          chartHistoryStore.redo();
          return;
        }
      }

      let next: EditorTool | null = null;
      switch (e.key.toLowerCase()) {
        case 'q': next = 'place-tap'; break;
        case 'w': next = 'place-touch'; break;
        case 'e': next = 'place-slide'; break;
        case 'r': {
          const now = performance.now();
          if (now - lastRTime < 300) {
            lastRTime = 0;
            setIsMultiSelect((v) => !v);
            setEditorTool('select');
            e.preventDefault();
            return;
          }
          lastRTime = now;
          if (editorToolRef.current !== 'select') setIsMultiSelect(false);
          next = 'select';
          break;
        }
        default: return;
      }
      e.preventDefault();
      setEditorTool(next);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control') setCtrlHeld(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [gameState]);

  useEffect(() => {
    const batchActive = effectiveMultiSelect
      ? selectedNoteIds.length >= 1
      : selectedNoteIds.length >= 2;
    if (!batchActive) setMarqueeMode('normal');
  }, [effectiveMultiSelect, selectedNoteIds]);

  return {
    editorTool,
    setEditorTool,
    editorToolRef,
    isMultiSelect,
    setIsMultiSelect,
    marqueeMode,
    setMarqueeMode,
    ctrlHeld,
    setCtrlHeld,
    effectiveMultiSelect,
    effectiveEditorTool,
  };
}
