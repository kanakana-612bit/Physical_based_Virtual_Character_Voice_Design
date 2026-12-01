// Writes the reference data that c/ve_tube_batch.c is checked against.
// All reference values come from the original time-domain evaluation (baseline.js):
//   area function -> impulse response -> spectrum -> resonance peaks
// Usage: node export_reference.js [ref.bin] [cases] [seed]
//
// File layout (little endian): "VTREF01\0", int32 {cases, sections, samples, bins},
// float64 loss[6] + glottal closure, float64 areas[cases][sections],
// float32 impulse response[cases][samples], float64 spectrum dB[cases][bins],
// int32 peak count[cases], float64 peak frequency[cases][4]
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { REPO, loadApp, sourceSha256 } = require("./load_app.js");

const outFile = process.argv[2] || path.join(__dirname, "..", "build", "ref.bin");
const nCases = Number(process.argv[3] || 512);
const seed = Number(process.argv[4] || 1);
if (!Number.isInteger(nCases) || nCases < 5 || !Number.isInteger(seed)) {
  console.error("usage: node export_reference.js [ref.bin] [cases >= 5] [seed]");
  process.exit(1);
}
// ref.bin for 512 cases, seed 1, written by Node 22 on x86-64 with the app.js of this branch
const RECORDED = {
  appSha256: "37df45059589371c891c92a562b2c322ab2e06ee00edacd41de54dc7aac07d1c",
  refSha256: "cd461166265cfcf4cf03642be6f3688817ee69d372bb48282b1cfc3137fc24d9",
};

loadApp({ before: "coreTubeResonancesForAreas = baselineCoreTubeResonancesForAreas;" });

globalThis.__cfg = { nCases, seed };
vm.runInThisContext(`
globalThis.__result = (() => {
  const SR = 44100, NY = 2048;
  const geometry = buildVocalTractGeometry();
  const motor = currentArticulationMotorProfile(state.constraints);
  const bases = ["a","i","u","e","o"].map((v) => Array.from(buildTubeAreaFunction(geometry, v, SR, motor).areas_cm2));
  const NS = bases[0].length;
  let s = (__cfg.seed >>> 0) || 1;                       // xorshift32
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const uni = (a) => (rnd() * 2 - 1) * a;
  const cases = bases.slice();
  while (cases.length < __cfg.nCases) {
    if (cases.length % 8 === 7) {                        // stress case: unrelated areas
      cases.push(Array.from({ length: NS }, () => Math.exp(Math.log(0.07) + rnd() * Math.log(14 / 0.07))));
    } else {                                             // solver-like case: smooth gains plus jitter
      const base = bases[Math.floor(rnd() * 5)];
      const warped = applyAreaControlPointGains(base, AREA_TUNING_HANDLES.map(() => Math.exp(uni(0.7))));
      cases.push(Array.from(warped, (a) => clamp(a * Math.exp(uni(0.15)), 0.07, 14)));
    }
  }
  const glottal = currentGlottalSourceParams(state.constraints, 1);
  const loss = currentTubeLossParams(state.constraints);
  const closure = glottalClosureProxyFromOpenQuotient(glottal.open_quotient);
  let mismatch = 0;
  const rows = cases.map((areas) => {
    // identical to the body of baselineCoreTubeResonancesForAreas, keeping the intermediates
    const impulse = synthesizeKellyLochbaumTube(areas, {
      sampleCount: NY, sampleRate: SR, sourceMode: "impulse", impulseAmplitude: 1, f0: 0, pressure: 900,
      effectiveClosure: closure, respiratorySupport: 1, tension: 1, amplitude: 1,
      motorControlPrecision: motor.motor_control_precision, glottalParams: glottal, lossParams: loss,
      lossModel: buildTubeDistributedLossModel(loss, SR, areas.length),
      internalOversamplingFactor: Math.min(2, physicalTubeOversamplingFactor()),
    });
    const spectrum = sampledMagnitudeSpectrum(impulse, SR, 120, 4500, 15);
    const peaks = selectResonancePeaks(spectrum, 260, 6).slice(0, 4);
    const direct = baselineCoreTubeResonancesForAreas(areas, SR, state.constraints, motor);
    if (JSON.stringify(direct) !== JSON.stringify(peaks)) mismatch++;
    return { areas, ir: impulse, db: spectrum.map((p) => p.level_db), peaks: direct.map((p) => p.frequency_hz) };
  });
  return { NS, NY, NF: rows[0].db.length, loss, closure, rows, mismatch };
})();
`);
const r = globalThis.__result, M = r.rows.length;
const parts = [Buffer.from("VTREF01\0", "latin1")];
const i32 = (a) => Buffer.from(new Int32Array(a).buffer);
const f64 = (a) => Buffer.from(new Float64Array(a).buffer);
const L = r.loss;
parts.push(i32([M, r.NS, r.NY, r.NF]));
parts.push(f64([L.wall_loss, L.viscothermal_loss, L.high_frequency_damping, L.wall_compliance,
  L.resonance_broadening, L.lip_radiation_smoothing, r.closure]));
for (const row of r.rows) parts.push(f64(row.areas));
for (const row of r.rows) parts.push(Buffer.from(new Float32Array(row.ir).buffer));
for (const row of r.rows) parts.push(f64(row.db));
parts.push(i32(r.rows.map((row) => row.peaks.length)));
for (const row of r.rows) parts.push(f64([0, 1, 2, 3].map((i) => row.peaks[i] ?? 0)));
const data = Buffer.concat(parts);
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(outFile, data);

const refSha = crypto.createHash("sha256").update(data).digest("hex");
const appSha = sourceSha256(path.join(REPO, "app.js"));
console.log(`wrote ${outFile}: ${M} cases, ${r.NS} sections, ${r.NY} samples, ${r.NF} bins`);
console.log("node", process.version, process.arch);
console.log("loss params:", JSON.stringify(L), "closure:", r.closure);
console.log("cases where the re-built options differ from the baseline function:", r.mismatch);
console.log("cases with fewer than 4 peaks:", r.rows.filter((x) => x.peaks.length < 4).length);
console.log("app.js sha256:", appSha, appSha === RECORDED.appSha256 ? "(as recorded)" : "(changed since the record)");
if (M === 512 && seed === 1) {
  console.log("ref.bin sha256:", refSha, refSha === RECORDED.refSha256
    ? "(identical to the recorded reference)"
    : "(differs from the record: check the Node version and app.js)");
} else {
  console.log("ref.bin sha256:", refSha);
}
if (r.mismatch) process.exit(1);
