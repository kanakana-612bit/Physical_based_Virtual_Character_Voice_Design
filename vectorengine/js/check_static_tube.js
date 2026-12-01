// Checks the frequency-domain evaluation now in app.js (coreTubeResonancesForAreas ->
// staticTubeResonancesForAreas) against the original time-domain one (baseline.js),
// and times both.
// Usage: node check_static_tube.js [ref.bin]      (areas are read from ref.bin)
// Exit code 1 if any resonance frequency or the generated /a/ area function differs.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { loadApp } = require("./load_app.js");

const refFile = process.argv[2] || path.join(__dirname, "..", "build", "ref.bin");
if (!fs.existsSync(refFile)) {
  console.error(`${refFile} not found. Run: node export_reference.js`);
  process.exit(1);
}
const buf = fs.readFileSync(refFile);
const M = buf.readInt32LE(8), NS = buf.readInt32LE(12), areasAt = 8 + 16 + 7 * 8;
globalThis.__areas = Array.from({ length: M }, (_, c) =>
  Array.from({ length: NS }, (_, s) => buf.readDoubleLE(areasAt + (c * NS + s) * 8)));

loadApp();
console.log("node", process.version, process.arch);
vm.runInThisContext(`
{
  const SR = 44100, motor = currentArticulationMotorProfile(state.constraints);
  const orig = (a) => baselineCoreTubeResonancesForAreas(a, SR, state.constraints, motor);
  const fast = (a) => coreTubeResonancesForAreas(a, SR, state.constraints, motor);
  const key = (p) => p.map((x) => x.frequency_hz).join(",");
  let same = 0, full = 0;
  const worst = { level_db: 0, prominence_db: 0, bandwidth_3db_hz: 0 };
  for (const a of __areas) {
    const x = orig(a), y = fast(a);
    const ok = key(x) === key(y);
    same += ok ? 1 : 0;
    full += JSON.stringify(x) === JSON.stringify(y) ? 1 : 0;
    if (ok) x.forEach((p, i) => { for (const k in worst) worst[k] = Math.max(worst[k], Math.abs((p[k] ?? 0) - (y[i][k] ?? 0))); });
  }
  console.log("same resonance frequencies:", same, "/", __areas.length);
  console.log("fully identical peak objects:", full, "/", __areas.length, " largest field differences:", JSON.stringify(worst));
  if (same !== __areas.length) process.exitCode = 1;
  for (const [label, fn] of [["original (time loop + decimation + Goertzel)", orig], ["frequency domain (app.js)", fast]]) {
    let best = Infinity;
    for (let rep = 0; rep < 5; rep++) {
      const t = process.hrtime.bigint();
      for (let i = 0; i < 200; i++) fn(__areas[i % __areas.length]);
      best = Math.min(best, Number(process.hrtime.bigint() - t) / 1e6 / 200);
    }
    console.log(label.padEnd(48), best.toFixed(3), "ms per evaluation,", (1000 / best).toFixed(0), "per second");
  }
}`);
// end to end: the app's inverse area adaptation for /a/ with either evaluation
vm.runInThisContext(`
{
  const SR = 44100;
  const current = coreTubeResonancesForAreas;
  const build = () => { state.phoneticAreaCalibrationCache.clear(); return buildTubeAreaFunction(buildVocalTractGeometry(), "a", SR, currentArticulationMotorProfile(state.constraints)); };
  const timed = () => { build(); let best = Infinity, out; for (let k = 0; k < 5; k++) { const t = process.hrtime.bigint(); out = build(); best = Math.min(best, Number(process.hrtime.bigint() - t) / 1e6); } return [best, out]; };
  let calls = 0;
  coreTubeResonancesForAreas = (...x) => { calls++; return baselineCoreTubeResonancesForAreas(...x); };
  const [t0, a] = timed(); const n = calls / 6;
  coreTubeResonancesForAreas = current;
  const [t1, b] = timed();
  console.log("build area function 'a' (evaluations per build: " + n + "):", t0.toFixed(1), "ms ->", t1.toFixed(1), "ms");
  const identical = JSON.stringify(a.areas_cm2) === JSON.stringify(b.areas_cm2);
  console.log("identical areas:", identical, " iterations:", a.phonetic_target_area_assist?.iterations);
  if (!identical) process.exitCode = 1;
}`);
