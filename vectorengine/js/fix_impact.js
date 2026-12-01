// Measures what the glottal-end interpolation fix in spatiallyOversampleTubeValues
// changes. "before" uses the old interpolation (baseline.js), "after" uses app.js.
// Both use the original time-domain resonance evaluation, so only the fix differs.
// Usage: node fix_impact.js          (runs both variants, then prints the tables)
// Internal: node fix_impact.js --variant before|after <out.json> [areas-of-before.json]
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const [flag, variant, outFile, areasFrom] = process.argv.slice(2);
if (flag === "--variant") measure(variant, outFile, areasFrom);
else report();

function measure(name, out, other) {
  const { loadApp } = require("./load_app.js");
  const hooks = ["coreTubeResonancesForAreas = baselineCoreTubeResonancesForAreas;"];
  if (name === "before") hooks.push("spatiallyOversampleTubeValues = baselineSpatiallyOversampleTubeValuesBeforeFix;");
  loadApp({ before: hooks.join("\n") });
  vm.runInThisContext("state.vocalTractGeometry = buildVocalTractGeometry();");
  vm.runInThisContext(`
  globalThis.__result = { vowels: {}, audio: {} };
  {
    const SR = 44100, motor = currentArticulationMotorProfile(state.constraints);
    for (const v of ["a","i","u","e","o"]) {
      const area = buildTubeAreaFunction(state.vocalTractGeometry, v, SR);
      const peaks = coreTubeResonancesForAreas(area.areas_cm2, SR, state.constraints, motor);
      __result.vowels[v] = { areas: area.areas_cm2, f: peaks.slice(0, 4).map((p) => p.frequency_hz) };
    }
    for (const t of ["a","i","u","e","o","ka","ma","mi","na","ni","nu","ne","no","n"]) {
      const audio = synthesizeSyllable(t);
      __result.audio[t] = { sampleRate: audio.sampleRate, samples: Array.from(audio.samples) };
    }
  }`);
  // resonances of the "before" areas under this variant (isolates the interpolation change)
  if (other) {
    globalThis.__other = JSON.parse(fs.readFileSync(other, "utf8")).vowels;
    vm.runInThisContext(`
    __result.sameAreas = {};
    for (const v of Object.keys(__other)) __result.sameAreas[v] =
      coreTubeResonancesForAreas(__other[v].areas, 44100, state.constraints, currentArticulationMotorProfile(state.constraints))
        .slice(0, 4).map((p) => p.frequency_hz);`);
    checkInterpolation();
  }
  fs.writeFileSync(out, JSON.stringify(globalThis.__result));
}

// The fixed function against an independent reference: linear interpolation between
// section centres, end values held outside them. Also counts where old and new differ.
function checkInterpolation() {
  const after = vm.runInThisContext("spatiallyOversampleTubeValues");
  const before = vm.runInThisContext("baselineSpatiallyOversampleTubeValuesBeforeFix");
  let seed = 1, worst = 0, changedElsewhere = 0;
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const cases = 20000;
  for (let t = 0; t < cases; t++) {
    const n = 1 + Math.floor(rnd() * 44), f = 2 + Math.floor(rnd() * 3);
    const a = Array.from({ length: n }, () => 0.02 + rnd() * 8);
    const got = after(a, f, 0.012), old = before(a, f, 0.012);
    got.forEach((v, i) => {
      const position = (i + 0.5) / f - 0.5;
      const x = Math.min(n - 1, Math.max(0, position)), lo = Math.floor(x), hi = Math.min(n - 1, lo + 1);
      worst = Math.max(worst, Math.abs(v - (a[lo] * (1 - (x - lo)) + a[hi] * (x - lo))));
      if (position >= 0 && v !== old[i]) changedElsewhere++;
    });
  }
  console.log(`interpolation, ${cases} random inputs: max error against the reference ${worst.toExponential(2)}, ` +
    `values changed outside the first-section edge: ${changedElsewhere}`);
  if (worst > 1e-9 || changedElsewhere) process.exitCode = 1;
}

function report() {
  const build = path.join(__dirname, "..", "build");
  fs.mkdirSync(build, { recursive: true });
  const beforeFile = path.join(build, "fix_impact_before.json"), afterFile = path.join(build, "fix_impact_after.json");
  console.log("node", process.version, process.arch, "(synthesizes 14 tokens twice; takes a while)");
  execFileSync(process.execPath, [__filename, "--variant", "before", beforeFile], { stdio: "inherit" });
  execFileSync(process.execPath, [__filename, "--variant", "after", afterFile, beforeFile], { stdio: "inherit" });
  const a = JSON.parse(fs.readFileSync(beforeFile, "utf8")), b = JSON.parse(fs.readFileSync(afterFile, "utf8"));

  console.log("\nvowel | same areas: F1..F4 shift [Hz] | full pipeline: before -> after | max area change [%]");
  for (const v of Object.keys(a.vowels)) {
    const x = a.vowels[v], y = b.vowels[v];
    const area = Math.max(...x.areas.map((s, i) => Math.abs(y.areas[i] - s) / s * 100));
    console.log(v, "|", x.f.map((f, i) => b.sameAreas[v][i] - f).join(" "), "|", x.f.join("/"), "->", y.f.join("/"), "|", area.toFixed(2));
  }

  console.log("\ntoken | samples | finite | peak before/after | level change [dB] | band spectrum change 0-5 kHz mean/max [dB] | max sample diff");
  for (const t of Object.keys(a.audio)) {
    const x = a.audio[t].samples, y = b.audio[t].samples, sr = a.audio[t].sampleRate;
    const rms = (s) => Math.sqrt(s.reduce((q, v) => q + v * v, 0) / s.length);
    const peak = (s) => s.reduce((q, v) => Math.max(q, Math.abs(v)), 0);
    const bx = bands(x, sr), by = bands(y, sr), top = Math.max(...bx);
    const d = Array.from(bx, (e, i) => (e > top * 1e-6 ? Math.abs(10 * Math.log10(by[i] / e)) : null)).filter((v) => v !== null);
    let diff = 0;
    for (let i = 0; i < Math.min(x.length, y.length); i++) diff = Math.max(diff, Math.abs(x[i] - y[i]));
    console.log(t.padEnd(3), "|", x.length === y.length ? x.length : `${x.length}/${y.length}`, "|", y.every(Number.isFinite),
      "|", peak(x).toFixed(3), peak(y).toFixed(3), "|", (20 * Math.log10(rms(y) / rms(x))).toFixed(3),
      "|", (d.reduce((q, v) => q + v, 0) / d.length).toFixed(2), Math.max(...d).toFixed(2), "|", diff.toFixed(3));
  }
}

// energy in 20 bands of 250 Hz (Hann window, 1024 points, half overlap)
function bands(s, sr) {
  const N = 1024, B = 20, W = 250, acc = new Float64Array(B);
  const kmax = Math.floor(B * W / (sr / N));
  const cos = Array.from({ length: N }, (_, i) => Math.cos(2 * Math.PI * i / N));
  const sin = Array.from({ length: N }, (_, i) => Math.sin(2 * Math.PI * i / N));
  for (let at = 0; at + N <= s.length; at += N / 2) {
    for (let k = 1; k < kmax; k++) {
      let re = 0, im = 0;
      for (let n = 0; n < N; n++) {
        const w = s[at + n] * (0.5 - 0.5 * cos[n]), m = (k * n) % N;
        re += w * cos[m]; im -= w * sin[m];
      }
      acc[Math.min(B - 1, Math.floor(k * sr / N / W))] += re * re + im * im;
    }
  }
  return acc;
}
