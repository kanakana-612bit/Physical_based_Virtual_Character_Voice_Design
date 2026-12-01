// Host-side timings that motivated the study: where the time goes in one second of
// two-mass source + tube synthesis, in one resonance evaluation and in one vowel.
// Usage: node bench_synthesis.js
// Internal: node bench_synthesis.js --vowel original|app
const { execFileSync } = require("child_process");
const vm = require("vm");
const { loadApp } = require("./load_app.js");

const [flag, mode] = process.argv.slice(2);
if (flag === "--vowel") {
  vowelTimings(mode);
} else {
  stageTimings();
  // One process per evaluation: swapping the function inside one process makes V8
  // re-optimise the callers and distorts the comparison.
  for (const m of ["original", "app"]) execFileSync(process.execPath, [__filename, "--vowel", m], { stdio: "inherit" });
}

function stageTimings() {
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
}`);
}

// A whole vowel as the app renders it. With the calibration cache cleared, the
// area adaptation for /a/ runs again on every call.
function vowelTimings(name) {
  loadApp(name === "original" ? { before: "coreTubeResonancesForAreas = baselineCoreTubeResonancesForAreas;" } : {});
  globalThis.__name = name === "original" ? "original evaluation" : "app.js";
  vm.runInThisContext(`
{
  const time = (label, fn) => {
    fn(); fn(); fn();
    const t = process.hrtime.bigint();
    for (let i = 0; i < 10; i++) fn();
    console.log(label.padEnd(68), (Number(process.hrtime.bigint() - t) / 1e7).toFixed(2), "ms");
  };
  let samples = 0;
  const render = () => { const r = synthesizeVowel("a", { sampleRate: 44100 }); samples = (r.samples || r).length; };
  time("synthesizeVowel('a'), " + __name + ", calibration cache cleared", () => { state.phoneticAreaCalibrationCache.clear(); render(); });
  time("synthesizeVowel('a'), " + __name + ", calibration cache kept", render);
  console.log("vowel samples:", samples);
}`);
}
