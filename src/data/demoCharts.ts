import { BUILTIN_LC1_TEXTS, BUILTIN_TRACK_IDS } from './builtin';
import { decodeLc1 } from '../formats/lc1';
import type { ChartData } from '../types/game';
// 新手教程谱面：由 TUTORIAL_DEFINITION 程序化组装，并入 Built-in 目录供普通启动使用。
import { createTutorialChart } from '../tutorial/tutorialChart';


const decoded: Record<string, ChartData> = {};
for (const id of BUILTIN_TRACK_IDS) {
  const charts = decodeLc1(BUILTIN_LC1_TEXTS[id]);
  decoded[id] = charts[id] as ChartData;
}

/** Built-in demo charts decoded from one LC1 file per track. */
export const DEMO_CHARTS: Record<string, ChartData> = {
  'neon-cyberspace': decoded['neon-cyberspace'],
  'nebula-drift': decoded['nebula-drift'],
  'cinder-to-crystal': decoded['cinder-to-crystal'],
  // 新手教程谱面并入 Built-in：song id='tutorial'，普通启动绕开引导流程。
  'tutorial': createTutorialChart(),

};
