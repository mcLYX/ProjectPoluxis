import type { ChartData, NoteData } from '../types/game';
import { TUTORIAL_DEFINITION } from '../tutorial/tutorialDefinition';
import type {
  TutorialCue,
  TutorialDefinition,
  TutorialNoteSpec,
  TutorialSection,
} from '../tutorial/types';

export const TUTORIAL_SECTIONS = TUTORIAL_DEFINITION.sections;

export const TUTORIAL_CUES: TutorialCue[] = TUTORIAL_SECTIONS.map((section) => section.cue);

export function getTutorialSectionAtBeat(beat: number): TutorialSection | null {
  for (const section of TUTORIAL_SECTIONS) {
    if (beat >= section.startBeat && beat < section.endBeat) return section;
  }
  return null;
}

export function getTutorialCueAtBeat(beat: number): TutorialCue | null {
  return getTutorialSectionAtBeat(beat)?.cue ?? null;
}

function tap(id: string, beat: number, x: number, y = 0): NoteData {
  return { id, type: 'tap', beat, x, y };
}

function touch(id: string, beat: number, x: number, y = 0): NoteData {
  return { id, type: 'touch', beat, x, y };
}

function slide(
  id: string,
  beat: number,
  x: number,
  y: number,
  nodes: Array<{ beat: number; x: number; y: number }>,
): NoteData {
  return {
    id,
    type: 'slide',
    beat,
    x,
    y,
    easing: 'sine-io',
    nodes: nodes.map((node) => ({ ...node, easing: 'sine-io' })),
  };
}

function buildExplicitNotes(section: TutorialSection, prefix: string): NoteData[] {
  return (section.notes ?? []).map((spec: TutorialNoteSpec, index: number) => {
    const beat = section.startBeat + spec.at;
    const id = `${prefix}-${index}`;
    if (spec.type === 'slide') {
      return slide(
        id,
        beat,
        spec.x,
        spec.y ?? 0,
        (spec.nodes ?? []).map((node) => ({
          beat: section.startBeat + node.at,
          x: node.x,
          y: node.y ?? 0,
        })),
      );
    }
    if (spec.type === 'touch') return touch(id, beat, spec.x, spec.y ?? 0);
    return tap(id, beat, spec.x, spec.y ?? 0);
  });
}

function buildNotes(section: TutorialSection): NoteData[] {
  const notes: NoteData[] = [];
  const prefix = `tut-${section.id}`;
  if (section.notes) return buildExplicitNotes(section, prefix);
  const start = section.startBeat + (section.readingBeats ?? 0);

  if (section.pattern === 'tap') {
    const xs = [-0.45, 0.35, -0.15, 0.5, -0.5, 0.1];
    let index = 0;
    for (let beat = start; beat <= section.endBeat - 2; beat += 2) {
      notes.push(tap(`${prefix}-${index}`, beat, xs[index % xs.length], index % 3 === 0 ? 0.12 : 0));
      index++;
    }
  }

  if (section.pattern === 'touch') {
    const count = Math.max(1, Math.floor(section.endBeat - start - 1));
    for (let beat = start, index = 0; beat <= section.endBeat - 2; beat += 1, index++) {
      const t = index / count;
      notes.push(touch(`${prefix}-${index}`, beat, -0.6 + t * 1.2, Math.sin(t * Math.PI * 2) * 0.18));
    }
  }

  if (section.pattern === 'slide') {
    notes.push(
      slide(`${prefix}-0`, start, -0.8, 0, [{ beat: start + 4, x: 0.8, y: 0 }]),
      slide(`${prefix}-1`, start + 6, 0.8, -0.3, [
        { beat: start + 9, x: 0, y: 0.3 },
        { beat: start + 12, x: -0.8, y: -0.3 },
      ]),
      slide(`${prefix}-2`, start + 14, -0.8, 0.2, [{ beat: start + 18, x: 0.8, y: 0.2 }]),
    );
  }

  if (section.pattern === 'mixed') {
    const base = start;
    notes.push(
      tap(`${prefix}-tap-0`, base, -0.55, 0.1),
      tap(`${prefix}-tap-1`, base + 4, 0.55, 0.1),
      touch(`${prefix}-touch-0`, base + 8, 0.55, -0.2),
      touch(`${prefix}-touch-1`, base + 8.5, 0.25, -0.2),
      touch(`${prefix}-touch-2`, base + 9, 0, -0.2),
      touch(`${prefix}-touch-3`, base + 9.5, -0.25, -0.2),
      touch(`${prefix}-touch-4`, base + 10, -0.55, -0.2),
      slide(`${prefix}-slide-0`, base + 14, -0.8, 0.15, [{ beat: base + 18, x: 0.8, y: 0.15 }]),
      tap(`${prefix}-tap-2`, base + 22, 0.55, 0.1),
      tap(`${prefix}-tap-3`, base + 26, -0.55, 0.1),
      touch(`${prefix}-touch-5`, base + 30, -0.5, 0.25),
      touch(`${prefix}-touch-6`, base + 30.5, -0.25, 0.25),
      touch(`${prefix}-touch-7`, base + 31, 0, 0.25),
      touch(`${prefix}-touch-8`, base + 31.5, 0.25, 0.25),
      touch(`${prefix}-touch-9`, base + 32, 0.5, 0.25),
      slide(`${prefix}-slide-1`, base + 34, 0.8, 0.1, [
        { beat: base + 38, x: -0.8, y: 0.1 },
      ]),
      tap(`${prefix}-tap-4`, base + 38, 0, 0),
    );
  }

  return notes;
}

export function createTutorialChart(
  definition: TutorialDefinition = TUTORIAL_DEFINITION,
): ChartData {
  const notes = definition.sections
    .flatMap(buildNotes)
    .sort((a, b) => a.beat - b.beat);
  return {
    metadata: {
      title: definition.song.title,
      artist: definition.song.artist,
      bpm: definition.song.bpm,
      offset: 0,
      difficulty: definition.song.difficulty,
      synthScoreId: definition.song.synthScoreId,
      noteColor: definition.song.noteColor,
      bgScheme: {
        gradientStart: definition.song.gradientStart,
        gradientEnd: definition.song.gradientEnd,
        accentColor: definition.song.accentColor,
      },
      effectToggles: {
        bloom: true,
        dynamicBackground: true,
        particles: true,
        projection: true,
        gridLines: true,
      },
    },
    notes,
    events: [],
  };
}

export function countSectionNotes(chart: ChartData, section: TutorialSection): number {
  return chart.notes.filter((note) => note.beat >= section.startBeat && note.beat < section.endBeat).length;
}
