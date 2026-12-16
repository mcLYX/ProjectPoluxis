import { useSyncExternalStore } from 'react';
import type { ConfirmAction } from '../components/ConfirmDialog';

export interface ConfirmRequest {
  title: string;
  message: string;
  actions: ConfirmAction[];
}

interface ActiveConfirm extends ConfirmRequest {
  resolve: (value: string) => void;
}

let active: ActiveConfirm | null = null;
const queue: ActiveConfirm[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((cb) => cb());
}

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

const getSnapshot = (): ConfirmRequest | null => active;

export function useConfirmDialog(): ConfirmRequest | null {
  return useSyncExternalStore(subscribe, getSnapshot);
}

export function resolveConfirmDialog(value: string): void {
  const cur = active;
  if (!cur) return;
  active = queue.shift() ?? null;
  notify();
  cur.resolve(value);
}

export function showConfirmDialog(req: ConfirmRequest): Promise<string> {
  return new Promise<string>((resolve) => {
    const entry: ActiveConfirm = { ...req, resolve };
    if (!active) {
      active = entry;
      notify();
    } else {
      queue.push(entry);
    }
  });
}

export async function confirmAction(opts: {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
}): Promise<boolean> {
  const res = await showConfirmDialog({
    title: opts.title,
    message: opts.message,
    actions: [
      { value: 'cancel', label: opts.cancelLabel, tone: 'ghost' },
      { value: 'confirm', label: opts.confirmLabel, tone: opts.danger ? 'danger' : 'primary' },
    ],
  });
  return res === 'confirm';
}
