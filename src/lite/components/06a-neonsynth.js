/* === NeonSynth Lite bridge ===
 * The build bundles the full app's score/chart sources with only the chiptune
 * voice set and ScoreReader. This file supplies the tiny Soundbank surface the
 * scheduler needs, then replaces Lite's legacy demo charts with the new tracks. */
  var LITE_CHIP_GAINS = {
    cyberKick: 0.92, gatedSnare: 0.84, neonHat: 0.68,
    pulseBass: 0.84, cyberArp: 0.72, holoPad: 0.78,
    neonLead: 0.82, glassBell: 0.74, cyberRiser: 0.72,
    subReese: 0.82, glitchStutter: 0.76, industrialClang: 0.78,
    crystalChoir: 0.76, acidScream: 0.74
  };

  function LiteChiptuneSoundbank() {
    this.ctx = null;
    this.target = null;
    this.master = null;
    this.voiceGains = {};
  }

  LiteChiptuneSoundbank.prototype.build = function () {
    if (!this.ctx || !this.target) return;
    var ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.95;
    this.master.connect(this.target);
    this.voiceGains = {};
    for (var id in LITE_CHIP_GAINS) {
      if (!LITE_CHIP_GAINS.hasOwnProperty(id)) continue;
      var gain = ctx.createGain();
      gain.gain.value = LITE_CHIP_GAINS[id];
      gain.connect(this.master);
      this.voiceGains[id] = gain;
    }
  };

  /* 老 WebKit 的 disconnect() 无参形式可能不可用；先把增益归零，保证静音。 */
  function liteChipSilence(node) {
    if (!node) return;
    try { node.gain.value = 0; } catch (e) { /* gain param unavailable */ }
    try { node.disconnect(); } catch (e2) {
      try { node.disconnect(0); } catch (e3) { /* nothing else to try */ }
    }
  }
  LiteChiptuneSoundbank.prototype.teardown = function () {
    liteChipSilence(this.master);
    for (var id in this.voiceGains) {
      if (!this.voiceGains.hasOwnProperty(id)) continue;
      liteChipSilence(this.voiceGains[id]);
    }
    this.master = null;
    this.voiceGains = {};
  };

  LiteChiptuneSoundbank.prototype.attachExternalContext = function (ctx, target) {
    if (this.ctx === ctx && this.target === target && this.master) return ctx;
    this.teardown();
    this.ctx = ctx;
    this.target = target;
    this.build();
    return ctx;
  };

  LiteChiptuneSoundbank.prototype.ensureContext = function () { return this.ctx; };
  LiteChiptuneSoundbank.prototype.getContext = function () { return this.ctx; };
  LiteChiptuneSoundbank.prototype.isVoiceAudible = function () { return true; };
  LiteChiptuneSoundbank.prototype.syncTempo = function () {};

  LiteChiptuneSoundbank.prototype.silencePending = function () {
    this.teardown();
    this.build();
  };

  LiteChiptuneSoundbank.prototype.trigger = function (voiceId, params) {
    if (!this.ctx || !this.voiceGains[voiceId]) return;
    var trigger = NeonLite.CHIPTUNE_VOICE_TRIGGERS[voiceId];
    if (!trigger) return;
    trigger(this.ctx, {
      dry: this.voiceGains[voiceId],
      reverbSend: this.voiceGains[voiceId],
      delaySend: this.voiceGains[voiceId],
      noiseBuffer: null
    }, params);
  };

  /* Event Showcase was removed from the shared dataset. Lite now mirrors the
   * full Built-in catalog: 3 decoded NeonSynth charts + the generated Tutorial
   * chart supplied by build-lite.mjs as window.LiteTutorialChart. */
  /* Chart data is bundled separately and is available even without Web Audio;
   * NeonLite only carries the score/audio engine. */
  var liteNeonCharts = (typeof window !== 'undefined' && window.LiteChartData) || null;
  var liteTutorialChart = (typeof window !== 'undefined' && window.LiteTutorialChart) || null;
  if (liteNeonCharts) {
    DEMO_CHARTS = {
      'neon-cyberspace': liteNeonCharts['neon-cyberspace'],
      'nebula-drift': liteNeonCharts['nebula-drift'],
      'cinder-to-crystal': liteNeonCharts['cinder-to-crystal']
    };
    if (liteTutorialChart) DEMO_CHARTS['tutorial'] = liteTutorialChart;
  }
