import type { ChartData, EasingType, NoteData } from '../types/game';

export function deleteSelectedNotes(chart: ChartData, selectedIds: string[]): NoteData[] {
  const selIds = new Set(selectedIds);
  const affectedChains = new Set<string>();
  for (const id of selIds) affectedChains.add(id.indexOf('#') >= 0 ? id.split('#')[0] : id);

  const deleteFromChain = (head: NoteData): NoteData[] => {
    const units: Array<{ id: string; beat: number; x: number; y: number; angle?: number; easing?: EasingType; selected: boolean }> = [
      { id: head.id, beat: head.beat, x: head.x, y: head.y, angle: head.angle, easing: head.easing, selected: selIds.has(head.id) },
      ...(head.nodes ?? []).map((nd, i) => ({
        id: `${head.id}#${i + 1}`, beat: nd.beat, x: nd.x, y: nd.y, angle: nd.angle, easing: nd.easing, selected: selIds.has(`${head.id}#${i + 1}`),
      })),
    ];
    const runs: Array<typeof units> = [];
    for (const u of units) {
      const last = runs[runs.length - 1];
      if (last && last[0].selected === u.selected) last.push(u);
      else runs.push([u]);
    }
    const out: NoteData[] = [];
    for (const run of runs) {
      if (run.length === 0 || run[0].selected) continue;
      const first = run[0];
      const isOriginalHead = first.id === head.id;
      const note: NoteData = {
        id: isOriginalHead ? head.id : `${head.id}-${Math.random().toString(36).slice(2, 8)}`,
        beat: first.beat,
        x: first.x,
        y: first.y,
        type: head.type,
        ...(head.color != null ? { color: head.color } : {}),
        ...((first.angle ?? head.angle) != null ? { angle: first.angle ?? head.angle } : {}),
        ...((first.easing ?? head.easing) != null ? { easing: first.easing ?? head.easing } : {}),
      };
      const children = run.slice(1).map((u) => ({
        beat: u.beat,
        x: u.x,
        y: u.y,
        ...(u.angle != null ? { angle: u.angle } : {}),
        ...(u.easing != null ? { easing: u.easing } : {}),
      }));
      if (children.length > 0) note.nodes = children;
      out.push(note);
    }
    return out;
  };

  const updatedNotes: NoteData[] = [];
  for (const n of chart.notes) {
    if (affectedChains.has(n.id)) updatedNotes.push(...deleteFromChain(n));
    else updatedNotes.push(n);
  }
  updatedNotes.sort((a, b) => a.beat - b.beat);
  return updatedNotes;
}
