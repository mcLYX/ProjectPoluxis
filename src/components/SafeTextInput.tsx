import React, { useEffect, useRef, useState } from 'react';
import { usePlatform } from '../platform/PlatformContext';
import { getPlatform } from '../platform';
import { getTranslation, useI18n } from '../i18n';
import { checkTextSafe } from '../utils/textSafety';

/** 文本审核失败时由 App 统一弹 toast，输入组件不关心宿主 UI。 */
export const TEXT_SAFETY_ERROR_EVENT = 'poluxis:text-safety-error';

export function reportTextSafetyError(reason: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<string>(TEXT_SAFETY_ERROR_EVENT, { detail: reason }));
}

let pendingAudits: Promise<unknown> = Promise.resolve();

/** 保存按钮在读取业务状态前等一次，避免 blur 审核还在飞就提交旧值。 */
export function waitForTextSafety(): Promise<unknown> {
  return pendingAudits;
}

function trackAudit(p: Promise<unknown>): void {
  pendingAudits = pendingAudits.then(() => p, () => p);
}

/** 极少数仍在用 window.prompt 的场景（如图层重命名）的统一审核入口。 */
export async function safePrompt(
  message: string,
  defaultValue: string,
  scene: string,
  label?: string,
): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const raw = window.prompt(message, defaultValue);
  if (raw === null) return null;
  const result = await checkTextSafe(await getPlatform(), raw, scene, label);
  if (!result.safe) {
    reportTextSafetyError(result.reason ?? getTranslation('textSafety.fallbackReason'));
    return null;
  }
  return raw;
}

interface CommonProps {
  /** 平台侧场景标识，见 TEXT_SAFETY_SCENES。 */
  scene: string;
  /** 出错提示里的字段名。 */
  label?: string;
  value: string | number;
  /** 审核通过后的值回写；业务侧拿到的永远是已审文本。 */
  onChange: (value: string) => void;
  /** 逐字符草稿回调（仅用于实时预览，不写持久状态）。 */
  onDraft?: (value: string) => void;
  /** 只有审核通过后才触发；不传则等价于 onChange。 */
  onCommit?: (value: string) => void;
  /** 单行输入按 Enter 时触发（失焦不触发）。 */
  onEnter?: () => void;
}

type SafeInputProps = CommonProps & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>;
type SafeTextAreaProps = CommonProps & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>;

function useSafeText(value: string | number, scene: string, label: string | undefined, onChange: (v: string) => void, onDraft?: (v: string) => void, onCommit?: (v: string) => void) {
  const { platform } = usePlatform();
  const { t } = useI18n();
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  const lastSafeRef = useRef(draft);
  const focusedRef = useRef(false);
  const busyRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) {
      setDraft(value == null ? '' : String(value));
      lastSafeRef.current = value == null ? '' : String(value);
    }
  }, [value]);

  const commit = async (): Promise<string> => {
    if (busyRef.current) return draft;
    busyRef.current = true;
    try {
      if (draft === lastSafeRef.current) {
        onCommit?.(draft);
        return draft;
      }
      const result = await checkTextSafe(platform, draft, scene, label);
      if (!result.safe) {
        const reason = result.reason || t('textSafety.rejected');
        setDraft(lastSafeRef.current);
        onChange(lastSafeRef.current);
        reportTextSafetyError(reason);
        return lastSafeRef.current;
      }
      lastSafeRef.current = draft;
      (onCommit ?? onChange)(draft);
      return draft;
    } finally {
      busyRef.current = false;
    }
  };

  const handleChange = (raw: string): void => {
    setDraft(raw);
    onDraft?.(raw);
  };

  return { draft, commit, handleChange, focusedRef };
}

/** 普通单行输入的审核包装：业务侧只声明 scene，不写审核调用。 */
export const SafeTextInput: React.FC<SafeInputProps> = ({
  scene, label, value, onChange, onDraft, onCommit, onEnter, onFocus, onBlur, onKeyDown, ...rest
}) => {
  const { draft, commit, handleChange, focusedRef } = useSafeText(value, scene, label, onChange, onDraft, onCommit);
  return (
    <input
      {...rest}
      value={draft}
      onFocus={(e) => { focusedRef.current = true; onFocus?.(e); }}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={(e) => { focusedRef.current = false; trackAudit(commit()); onBlur?.(e); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          e.preventDefault();
          trackAudit(commit());
          onEnter?.();
          return;
        }
        onKeyDown?.(e);
      }}
    />
  );
};

/** 多行输入（编辑器 DSL / 事件文本等）的审核包装。 */
export const SafeTextArea: React.FC<SafeTextAreaProps> = ({
  scene, label, value, onChange, onDraft, onCommit, onFocus, onBlur, ...rest
}) => {
  const { draft, commit, handleChange, focusedRef } = useSafeText(value, scene, label, onChange, onDraft, onCommit);
  return (
    <textarea
      {...rest}
      value={draft}
      onFocus={(e) => { focusedRef.current = true; onFocus?.(e); }}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={(e) => { focusedRef.current = false; trackAudit(commit()); onBlur?.(e); }}
    />
  );
};
