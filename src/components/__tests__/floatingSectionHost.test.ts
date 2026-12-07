import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SECTION_ORDER } from '../editor/FloatingSectionHost';

describe('EditorSectionHost SECTION_ORDER integrity', () => {
  it('matches the exact section count and order in VisualChartEditor so dragging never silently breaks', () => {
    const editorSrc = readFileSync(resolve(process.cwd(), 'src/components/VisualChartEditor.tsx'), 'utf8');
    const hostStart = editorSrc.indexOf('<EditorSectionHost sectionClass={sectionClass}>');
    const hostEnd = editorSrc.indexOf('</EditorSectionHost>', hostStart);
    expect(hostStart).toBeGreaterThan(-1);
    expect(hostEnd).toBeGreaterThan(hostStart);

    const body = editorSrc.slice(hostStart, hostEnd);
    const matches = Array.from(body.matchAll(/<div className=\{sectionClass\}>\s*<button onClick=\{\(\) => toggleSection\('([^']+)'\)/g));
    const domKeys = matches.map((m) => m[1]);

    expect(domKeys).toEqual(SECTION_ORDER);
    const batchIdx = SECTION_ORDER.indexOf('batch');
    const brainwaveIdx = SECTION_ORDER.indexOf('brainwave');
    expect(brainwaveIdx).toBe(batchIdx + 1);
  });
});
