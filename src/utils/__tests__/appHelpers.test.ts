import { describe, expect, it } from 'vitest';
import { setProgressScale } from '../appHelpers';

describe('setProgressScale', () => {
  it('skips redundant DOM style writes when quantized ratio is unchanged', () => {
    let writeCount = 0;
    let current = '';
    const el = {
      style: {
        get transform() {
          return current;
        },
        set transform(val: string) {
          writeCount++;
          current = val;
        },
      },
    } as unknown as HTMLElement;

    setProgressScale(el, 0.5);
    expect(writeCount).toBe(1);
    expect(current).toBe('scaleX(0.5)');

    setProgressScale(el, 0.50001);
    expect(writeCount).toBe(1);

    setProgressScale(el, 0.75);
    expect(writeCount).toBe(2);
    expect(current).toBe('scaleX(0.75)');

    setProgressScale(el, Number.NaN);
    expect(writeCount).toBe(3);
    expect(current).toBe('scaleX(0)');
  });

  it('temporarily disables CSS transition for immediate seek/reset writes', () => {
    let transform = '';
    let transition = 'transform 80ms linear';
    let transitionWrites = 0;
    const el = {
      offsetWidth: 0,
      style: {
        get transform() { return transform; },
        set transform(val: string) { transform = val; },
        get transition() { return transition; },
        set transition(val: string) { transitionWrites++; transition = val; },
      },
    } as unknown as HTMLElement;

    setProgressScale(el, 0.4);
    expect(transitionWrites).toBe(0);

    setProgressScale(el, 0.8, true);
    expect(transform).toBe('scaleX(0.8)');
    expect(transitionWrites).toBe(2);
    expect(transition).toBe('transform 80ms linear');
  });
});
