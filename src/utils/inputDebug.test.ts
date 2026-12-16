import { describe, expect, it } from 'vitest';
import { getInputDebugApi, isInputDebugEnabled } from './inputDebug';

describe('inputDebug', () => {
  it('is disabled without the URL flag and keeps a reusable API', () => {
    expect(isInputDebugEnabled()).toBe(false);
    const api = getInputDebugApi();
    expect(api.enabled).toBe(false);
    expect(api.records).toEqual([]);
    expect(typeof api.dump).toBe('function');
    expect(typeof api.text).toBe('function');
    expect(typeof api.exportTapLog).toBe('function');
    expect(typeof api.print).toBe('function');
    expect(typeof api.printTapLog).toBe('function');
    expect(typeof api.download).toBe('function');
    expect(typeof api.copy).toBe('function');
    api.mark('ignored');
    expect(api.records).toEqual([]);
  });
});
