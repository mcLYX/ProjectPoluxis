import React, { useEffect, useRef, useState } from 'react';

/**
 * 节流颜色选择器：原生 <input type="color"> 在系统调色盘拖动时会按帧率连续触发 onChange，
 * 若直接写入状态会引发高频重建与存盘。此处本地即时回显，对外按 throttleMs 节流提交，
 * 并在失焦/卸载时 flush 最终值，双击时同步取消待发定时器。
 */
export function ColorField({
  value,
  onChange,
  onDoubleClick,
  onBlur,
  throttleMs = 90,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: string;
  onChange: (hex: string) => void;
  throttleMs?: number;
}) {
  const [local, setLocal] = useState(value);
  const lastEmitRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (pendingRef.current === null) setLocal(value);
  }, [value]);

  const flush = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = pendingRef.current;
    if (next !== null) {
      pendingRef.current = null;
      lastEmitRef.current = performance.now();
      onChangeRef.current(next);
    }
  };

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  return (
    <input
      {...rest}
      type="color"
      value={local}
      onChange={(e) => {
        const next = e.target.value;
        setLocal(next);
        pendingRef.current = next;
        const now = performance.now();
        const elapsed = now - lastEmitRef.current;
        if (elapsed >= throttleMs) {
          flush();
        } else if (timerRef.current === null) {
          timerRef.current = window.setTimeout(flush, throttleMs - elapsed);
        }
      }}
      onBlur={(e) => {
        flush();
        onBlur?.(e);
      }}
      onDoubleClick={(e) => {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        pendingRef.current = null;
        onDoubleClick?.(e);
      }}
    />
  );
}
