// Host-side timings that motivated the study: where the time goes in one second of
// two-mass source + tube synthesis, in one resonance evaluation and in one vowel.
// Usage: node bench_synthesis.js
const vm = require("vm");
const { loadApp } = require("./load_app.js");

loadApp();
console.log("node", process.version, process.arch);
vm.runInThisContext(`
{
  const SR = 44100;
  const geometry = buildVocalTractGeometry();
  const motor = currentArticulationMotorProfile(state.constraints);
  const af = buildTubeAreaFunction(geometry, "a", SR, motor);
  console.log("tube sections (output grid):", af.areas_cm2.length, " internal:", af.areas_cm2.length * 2);
  const time = (label, fn, n) => {
    fn(); fn();
    const t = process.hrtime.bigint();
    for (let i = 0; i < n; i++) fn();
    const ms = Number(process.hrtime.bigint() - t) / 1e6 / n;
    console.log(label.padEnd(68), ms.toFixed(2), "ms");
    return ms;
  };
  const glottalParams = currentGlottalSourceParams(state.constraints, 1), lossParams = currentTubeLossParams(state.constraints);
  const base = { sampleCount: SR, sampleRate: SR, f0: 220, pressure: 900, effectiveClosure: 0.55, respiratorySupport: 1,
    tension: 1, amplitude: 0.9, motorControlPrecision: motor.motor_control_precision, glottalParams, lossParams,
    selfOscillatingSourceEnabled: true };
  time("1 s audio: two-mass source + KL tube, 2x grid (incl. wrapper)", () => synthesizeKellyLochbaumTube(af.areas_cm2, base), 10);
  const hiAreas = spatiallyOversampleTubeValues(af.areas_cm2, 2, 0.012), hiOptions = highResolutionTubeOptions(base, 2, 0.012);
  const core = time("  core time stepping only", () => synthesizeKellyLochbaumTubeCore(hiAreas, hiOptions), 10);
  const high = synthesizeKellyLochbaumTubeCore(hiAreas, hiOptions);
  time("  band-limited decimation only", () => bandlimitedDecimate(high, 2, SR), 10);
  console.log("  core ns per section update:", (core * 1e6 / (hiOptions.sampleCount * hiAreas.length)).toFixed(2));
  time("resonance evaluation, original (2048-sample IR + Goertzel)", () => baselineCoreTubeResonancesForAreas(af.areas_cm2, SR, state.constraints, motor), 200);
  time("resonance evaluation, app.js (frequency domain)", () => coreTubeResonancesForAreas(af.areas_cm2, SR, state.constraints, motor), 200);
  const current = coreTubeResonancesForAreas;
  const vowel = () => { state.phoneticAreaCalibrationCache.clear(); return synthesizeVowel("a", { sampleRate: SR }); };
  coreTubeResonancesForAreas = baselineCoreTubeResonancesForAreas;
  time("synthesizeVowel('a'), original evaluation, calibration cache cleared", vowel, 5);
  coreTubeResonancesForAreas = current;
  time("synthesizeVowel('a'), app.js, calibration cache cleared", vowel, 5);
  time("synthesizeVowel('a'), app.js, calibration cache kept", () => synthesizeVowel("a", { sampleRate: SR }), 5);
  const rendered = synthesizeVowel("a", { sampleRate: SR });
  console.log("vowel samples:", (rendered.samples || rendered).length);
}`);
