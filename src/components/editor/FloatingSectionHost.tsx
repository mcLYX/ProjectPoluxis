import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { PanelLeftClose } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  DOCK_EDGE_PX,
  editorLayoutStore,
  useEditorLayout,
  type EditorSectionKey,
} from '../../stores/editorLayoutStore';
import { clampFloatingPos } from '../../utils/chartHistory';

const SECTION_TITLE_KEYS: Record<EditorSectionKey, string> = {
  view: 'editor.view',
  tools: 'editor.modeTools',
  extraFunction: 'editor.extraFunction',
  brainwave: 'editor.brainwave.title',
  playtest: 'editor.playTestMode',
  layers: 'editor.layers',
  events: 'editor.events',
  rules: 'editor.rules',
  metadata: 'editor.metadata',
  timing: 'editor.timing',
  batch: 'editor.rangeOp',
  importExport: 'editor.importExport',
  extraContent: 'editor.extraContent',
  history: 'editor.history',
};

const floatingSectionNodes = new Map<EditorSectionKey, HTMLDivElement>();
const floatingSectionPos = new Map<EditorSectionKey, { x: number; y: number }>();

function getSidebarRight(): number {
  const el = document.querySelector('.editor-sidebar-glass');
  return el ? el.getBoundingClientRect().right : 320;
}

function shouldIgnoreSectionDrag(target: EventTarget | null, sectionClass: string): boolean {
  const el = target instanceof Element ? target : null;
  if (!el) return true;
  if (
    el.closest(
      'input, textarea, select, label, a, canvas, [contenteditable="true"], [data-ui-click], [role="slider"]',
    )
  ) {
    return true;
  }
  const btn = el.closest('button');
  if (!btn) return false;
  const parent = btn.parentElement;
  if (!parent) return true;
  const isSectionRoot =
    parent.className === sectionClass || parent.hasAttribute('data-floating-section');
  return !isSectionRoot || parent.firstElementChild !== btn;
}

function beginSectionDrag(
  e: React.PointerEvent,
  key: EditorSectionKey,
  fromSidebar: boolean,
): void {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const sidebarRight = fromSidebar ? getSidebarRight() : 0;
  let baseX = e.clientX;
  let baseY = e.clientY;
  let basePos =
    editorLayoutStore.getPos(key) ??
    clampFloatingPos(e.clientX - 24, e.clientY - 16, window.innerWidth, window.innerHeight);
  let lastPos = basePos;
  let detached = !fromSidebar;
  let moved = false;
  floatingSectionPos.set(key, basePos);
  const floatingId = `section:${key}`;
  if (!fromSidebar) {
    editorLayoutStore.bringToFront(floatingId);
    const curEl = floatingSectionNodes.get(key);
    if (curEl) curEl.style.zIndex = String(editorLayoutStore.getZIndex(floatingId));
  }

  const applyPos = (commitLayout: boolean): void => {
    floatingSectionPos.set(key, lastPos);
    const el = floatingSectionNodes.get(key);
    if (el) {
      if (commitLayout) {
        el.style.transform = '';
        el.style.left = `${lastPos.x}px`;
        el.style.top = `${lastPos.y}px`;
      } else {
        el.style.transform = `translate3d(${lastPos.x - basePos.x}px, ${lastPos.y - basePos.y}px, 0)`;
      }
      el.style.zIndex = String(editorLayoutStore.getZIndex(floatingId));
    }
  };

  const move = (ev: PointerEvent) => {
    if (fromSidebar && !detached) {
      if (ev.clientX <= sidebarRight) return;
      detached = true;
      moved = true;
      baseX = ev.clientX;
      baseY = ev.clientY;
      basePos = clampFloatingPos(
        ev.clientX - 24,
        ev.clientY - 16,
        window.innerWidth,
        window.innerHeight,
      );
      lastPos = basePos;
      applyPos(true);
      editorLayoutStore.setFloating(key, basePos);
      return;
    }
    if (!moved && Math.abs(ev.clientX - baseX) + Math.abs(ev.clientY - baseY) < 4) return;
    moved = true;
    lastPos = clampFloatingPos(
      basePos.x + (ev.clientX - baseX),
      basePos.y + (ev.clientY - baseY),
      window.innerWidth,
      window.innerHeight,
    );
    applyPos(false);
    editorLayoutStore.setDockHint(ev.clientX <= DOCK_EDGE_PX);
  };
  const up = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    editorLayoutStore.setDockHint(false);
    if ((fromSidebar && !detached) || !moved) {
      const el = floatingSectionNodes.get(key);
      if (el) el.style.transform = '';
      return;
    }
    applyPos(true);
    const swallow = (ce: MouseEvent) => {
      ce.stopPropagation();
      ce.preventDefault();
    };
    window.addEventListener('click', swallow, true);
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    if (ev.clientX <= DOCK_EDGE_PX) editorLayoutStore.setDocked(key);
    else editorLayoutStore.setFloating(key, lastPos);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

function FloatingSection({
  sectionKey,
  sectionClass,
  children,
}: {
  sectionKey: EditorSectionKey;
  sectionClass: string;
  children: React.ReactNode;
}) {
  const layout = useEditorLayout();
  const ref = useRef<HTMLDivElement | null>(null);
  const floatingId = `section:${sectionKey}`;
  const zIndex = editorLayoutStore.getZIndex(floatingId);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const p = editorLayoutStore.getPos(sectionKey);
    if (p) {
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
    }
    floatingSectionNodes.set(sectionKey, el);
    return () => {
      floatingSectionNodes.delete(sectionKey);
    };
  }, [sectionKey]);
  const initialPos = floatingSectionPos.get(sectionKey) ?? editorLayoutStore.getPos(sectionKey);
  void layout;
  const body = React.isValidElement(children)
    ? (children.props as { children?: React.ReactNode }).children
    : children;
  return createPortal(
    <div
      ref={ref}
      data-floating-section="1"
      className="floating-section-panel glass-panel-strong fixed pointer-events-auto w-80 font-rajdhani text-white text-xs select-none rounded-2xl max-h-[70vh] overflow-y-auto overflow-x-hidden border-white/15"
      style={{ left: initialPos?.x ?? 400, top: initialPos?.y ?? 96, zIndex }}
      onContextMenu={(ev) => ev.preventDefault()}
      onPointerDownCapture={() => {
        editorLayoutStore.bringToFront(floatingId);
      }}
      onPointerDown={(ev) => {
        if (shouldIgnoreSectionDrag(ev.target, sectionClass)) return;
        beginSectionDrag(ev, sectionKey, false);
      }}
    >
      {body}
    </div>,
    document.body,
  );
}

export const SECTION_ORDER: EditorSectionKey[] = [
  'view',
  'tools',
  'extraFunction',
  'playtest',
  'layers',
  'events',
  'rules',
  'metadata',
  'timing',
  'batch',
  'brainwave',
  'history',
  'importExport',
  'extraContent',
];

export function EditorSectionHost({
  children,
  sectionClass,
}: {
  children: React.ReactNode;
  sectionClass: string;
}) {
  const { t } = useI18n();
  const layout = useEditorLayout();
  const items = React.Children.map(children, (c) => c) ?? [];
  const sectionCount = items.filter(
    (c) => React.isValidElement(c) && (c.props as { className?: unknown }).className === sectionClass,
  ).length;
  const matched = sectionCount === SECTION_ORDER.length;
  let orderIdx = 0;
  const floating: Array<{ key: EditorSectionKey; node: React.ReactNode }> = [];

  const rendered = items.map((child, idx) => {
    if (!React.isValidElement(child)) {
      return <React.Fragment key={`plain-${idx}`}>{child}</React.Fragment>;
    }
    const isSection = (child.props as { className?: unknown }).className === sectionClass;
    if (!isSection || !matched) {
      return <React.Fragment key={`plain-${idx}`}>{child}</React.Fragment>;
    }
    const key = SECTION_ORDER[orderIdx++];
    if (!key) return <React.Fragment key={`plain-${idx}`}>{child}</React.Fragment>;
    const title = t(SECTION_TITLE_KEYS[key]);
    if (key in layout.floating) {
      floating.push({ key, node: child });
      return (
        <button
          key={`dock-${key}`}
          type="button"
          onClick={() => editorLayoutStore.setDocked(key)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl glass-sub border-cyan-400/25 text-[11px] text-cyan-200 hover:bg-white/10 transition cursor-pointer"
          title={t('editor.dockModule')}
        >
          <span className="truncate">
            {t('editor.floatingModule')} · {title}
          </span>
          <PanelLeftClose size={12} />
        </button>
      );
    }
    return (
      <div
        key={`docked-${key}`}
        className="relative [&>div>button:first-child]:cursor-grab"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={(ev) => {
          if (shouldIgnoreSectionDrag(ev.target, sectionClass)) return;
          beginSectionDrag(ev, key, true);
        }}
      >
        {child}
      </div>
    );
  });

  return (
    <>
      {rendered}
      {floating.map(({ key, node }) => (
        <FloatingSection key={`float-${key}`} sectionKey={key} sectionClass={sectionClass}>
          {node}
        </FloatingSection>
      ))}
      {layout.dockHint &&
        createPortal(
          <div className="fixed left-0 top-0 bottom-0 w-6 z-[55] pointer-events-none bg-cyan-400/25 border-r-2 border-cyan-300 flex items-center justify-center">
            <span className="text-[10px] font-bold text-cyan-100 whitespace-nowrap rotate-[-90deg]">
              {t('editor.dockHint')}
            </span>
          </div>,
          document.body,
        )}
    </>
  );
}
