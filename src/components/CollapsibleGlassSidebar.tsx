import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface CollapsibleGlassSidebarProps {
  expanded: boolean;
  onToggle: () => void;
  title: React.ReactNode;
  icon: React.ReactNode;
  collapseTitle: string;
  expandTitle: string;
  expandedWidthClass?: string;
  keepChildrenMounted?: boolean;
  headerExtra?: React.ReactNode;
  collapsedContent: React.ReactNode;
  children: React.ReactNode;
}

export const CollapsibleGlassSidebar: React.FC<CollapsibleGlassSidebarProps> = ({
  expanded,
  onToggle,
  title,
  icon,
  collapseTitle,
  expandTitle,
  expandedWidthClass = 'w-72 sm:w-80',
  keepChildrenMounted = false,
  headerExtra,
  collapsedContent,
  children,
}) => (
  <div
    className={`absolute top-0 bottom-0 left-0 transition-all duration-300 pointer-events-auto flex flex-col bg-white/[0.05] editor-sidebar-glass border-r border-white/12 text-white shadow-2xl z-30 overflow-hidden ${
      expanded ? expandedWidthClass : 'w-12'
    }`}
    style={{
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)',
      // 安全区留空：整块面板内缩到安全区内侧，而不是把安全区当 padding 填进面板。
      // 旧写法把 safe-left 同时加进 width 又当 paddingLeft：w-80 的 !important
      // 会覆盖内联 width，只剩 padding 生效，内容盒被挤掉 safe-left，而内部
      // w-80 子节点宽度不变，展开后右侧内容被 overflow-hidden 裁掉。
      left: 'var(--safe-left)',
      top: 'var(--safe-top-bar)',
      bottom: 'var(--safe-bottom)',
      maxWidth: 'calc(100vw - var(--safe-left) - var(--safe-right))',
    }}
  >
    <div className="relative flex items-center h-12 p-3 border-b border-white/10 bg-white/[0.03] shrink-0">
      <div
        className={`absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-2 whitespace-nowrap transition-opacity duration-200 ${
          expanded ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="w-6 h-6 rounded bg-cyan-500/20 text-cyan-300 flex items-center justify-center border border-cyan-400/40 shrink-0">
          {icon}
        </div>
        <span className="font-bold font-orbitron text-sm tracking-wider text-white/90">
          {title}
        </span>
        {headerExtra}
      </div>
      <button
        type="button"
        onClick={onToggle}
        className={`p-1 rounded-lg hover:bg-white/10 text-cyan-300 transition cursor-pointer ${
          expanded ? 'ml-auto' : 'mx-auto'
        }`}
        title={expanded ? collapseTitle : expandTitle}
      >
        {expanded ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
      </button>
    </div>

    {keepChildrenMounted ? (
      <div className="relative flex-1 min-h-0">
        {collapsedContent}
        {children}
      </div>
    ) : !expanded ? (
      collapsedContent
    ) : (
      children
    )}
  </div>
);
