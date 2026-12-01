// Comparison baselines. app.js in this branch already contains both changes
// under study, so the previous code is kept here. The function bodies are copied
// unchanged from app.js of CharactorVoiceLab commit 6bc733b; only the names differ.
// Load after app.js: they call the app's own helpers.

// Original time-domain evaluation: impulse response by time stepping (2048 samples),
// then a Goertzel spectrum and peak selection.
function baselineCoreTubeResonancesForAreas(areas, sampleRate, constraints, motorProfile) {
  const glottalParams = currentGlottalSourceParams(constraints, 1);
  const lossParams = currentTubeLossParams(constraints);
  const lossModel = buildTubeDistributedLossModel(lossParams, sampleRate, areas.length);
  const analysisOversamplingFactor = Math.min(2, physicalTubeOversamplingFactor());
  const impulse = synthesizeKellyLochbaumTube(areas, {
    sampleCount: 2048,
    sampleRate,
    sourceMode: "impulse",
    impulseAmplitude: 1,
    f0: 0,
    pressure: 900,
    effectiveClosure: glottalClosureProxyFromOpenQuotient(glottalParams.open_quotient),
    respiratorySupport: 1,
    tension: 1,
    amplitude: 1,
    motorControlPrecision: motorProfile.motor_control_precision,
    glottalParams,
    lossParams,
    lossModel,
    internalOversamplingFactor: analysisOversamplingFactor,
  });
  const spectrum = sampledMagnitudeSpectrum(impulse, sampleRate, 120, 4500, 15);
  return selectResonancePeaks(spectrum, 260, 6).slice(0, 4);
}

// Interpolation BEFORE the glottal-end fix. Used only to measure what the fix changes.
function baselineSpatiallyOversampleTubeValuesBeforeFix(values, factor, minimumValue) {
  if (factor <= 1) return Array.from(values);
  const source = Array.from(values, (value) => Math.max(minimumValue, Number(value) || minimumValue));
  const targetCount = Math.max(1, source.length * factor);
  return Array.from({ length: targetCount }, (_, index) => {
    const sourcePosition = ((index + 0.5) / targetCount) * source.length - 0.5;
    const left = clamp(Math.floor(sourcePosition), 0, source.length - 1);
    const right = clamp(left + 1, 0, source.length - 1);
    const fraction = clamp(sourcePosition - Math.floor(sourcePosition), 0, 1);
    return source[left] + (source[right] - source[left]) * fraction;
  });
}
