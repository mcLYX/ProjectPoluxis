import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string): string => readFileSync(resolve(process.cwd(), rel), 'utf8');
const audioSrc = read('src/lite/components/07-audio.js');
const chipSrc = read('src/lite/components/06a-neonsynth.js');

describe('Lite 暂停时的旧 WebAudio 兜底', () => {
  it('停止时立即把 BGM gain 归零，恢复时还原音量', () => {
    expect(audioSrc).toContain('LiteAudio.prototype.setBgmGainImmediate');
    const stopBody = audioSrc.slice(
      audioSrc.indexOf('LiteAudio.prototype.stop = function'),
      audioSrc.indexOf('LiteAudio.prototype.getCurrentTime'),
    );
    expect(stopBody).toContain('this.setBgmGainImmediate(0)');
    expect(audioSrc).toContain('this.setBgmGainImmediate(this.musicVolume)');
  });

  it('暂停期间调音量不会解除静音', () => {
    const volumeBody = audioSrc.slice(
      audioSrc.indexOf('LiteAudio.prototype.setMusicVolume = function'),
      audioSrc.indexOf('LiteAudio.prototype.setEffectVolume'),
    );
    expect(volumeBody).toContain('if (!this.isPlaying)');
    expect(volumeBody).toContain('this.bgmGain.gain.value = 0');
  });

  it('source 启动/停止/disconnect 都有 noteOn/noteOff 兜底', () => {
    expect(audioSrc).toContain('node.noteOn || node.webkitNoteOn');
    expect(audioSrc).toContain('node.noteOff || node.webkitNoteOff');
    expect(audioSrc).toContain('node.disconnect(0)');
    const stopBody = audioSrc.slice(
      audioSrc.indexOf('LiteAudio.prototype.stop = function'),
      audioSrc.indexOf('LiteAudio.prototype.getCurrentTime'),
    );
    expect(stopBody).toContain('liteStopSource(this.bgmSource)');
  });

  it('合成器 teardown 先把旧增益归零再断开', () => {
    expect(chipSrc).toContain('function liteChipSilence');
    expect(chipSrc).toContain('node.gain.value = 0');
    const teardown = chipSrc.slice(
      chipSrc.indexOf('LiteChiptuneSoundbank.prototype.teardown'),
      chipSrc.indexOf('LiteChiptuneSoundbank.prototype.attachExternalContext'),
    );
    expect(teardown).toContain('liteChipSilence(this.master)');
    expect(teardown).toContain('liteChipSilence(this.voiceGains[id])');
  });
});
