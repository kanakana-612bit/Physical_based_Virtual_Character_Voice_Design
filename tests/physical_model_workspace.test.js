const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "workspace.css"), "utf8");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const workspace = fs.readFileSync(path.join(root, "workspace.js"), "utf8");

if (!/data-tab-target="physicalModelTab"><span>02<\/span>物理モデル<\/button>/.test(html)) {
  throw new Error("The physical vocal-tract workspace tab is missing");
}

for (const id of [
  "physicalSagittalCanvas",
  "physicalAreaCanvas",
  "physicalTransferCanvas",
  "physicalGlottalCanvas",
  "physicalCrossSectionCanvas",
  "editAreaModeBtn",
  "editWidthModeBtn",
  "physicalModelStatus",
]) {
  if (!new RegExp(`id="${id}"`).test(html)) throw new Error(`Missing physical workspace element: ${id}`);
}

for (const vowel of ["a", "i", "u", "e", "o"]) {
  if (!new RegExp(`data-physical-vowel="${vowel}"`).test(html)) {
    throw new Error(`Missing physical workspace vowel selector: ${vowel}`);
  }
}

const sampleRateSelectors = html.match(/data-output-sample-rate/g) ?? [];
if (sampleRateSelectors.length !== 2 || !/value="44100"/.test(html) || !/value="48000"/.test(html)) {
  throw new Error("The synchronized 44.1/48 kHz output sample-rate controls are missing");
}

if (!/function setOutputSampleRate\([\s\S]*state\.physicalTransferCache = null/.test(app)
  || !/const sampleRate = currentOutputSampleRate\(\)/.test(app)
  || !/output_sample_rate_hz: currentOutputSampleRate\(\)/.test(app)) {
  throw new Error("The sample-rate controls are not connected to physical synthesis and TTS output");
}

if (!/function drawPhysicalModelWorkspace\([\s\S]*buildTubeAreaFunction\([\s\S]*currentPhysicalTransferAnalysis\(/.test(app)) {
  throw new Error("The physical workspace is not connected to the existing area-function and transfer models");
}

if (!/drawTractProfileCanvas\(els\.physicalAreaCanvas, geometry, "physical", false\)/.test(app)
  || !/state\.areaTuningDrag = \{ \.\.\.hit, surface \}/.test(app)) {
  throw new Error("The physical A(x) canvas does not share the existing manual tuning state");
}

if (!/\["physicalModelTab", "vowelTab", "consonantTab"\]/.test(workspace)
  || !/class="audition-home"/.test(html)
  || /class="floating-action-dock"/.test(html)) {
  throw new Error("The shared audition home is not integrated in the design stages");
}

if (!/function playActivePhonemePreview\(\)[\s\S]*state\.activeTab === "consonantTab"[\s\S]*playNasalCalibrationVariant\(true\)[\s\S]*playVowel\(\)/.test(app)
  || !/playSampleButton\.addEventListener\("click", playActivePhonemePreview\)/.test(app)) {
  throw new Error("The shared sample button does not dispatch consonant and vowel previews correctly");
}

if (!/\.studio-layout\s*\{[^}]*grid-template-columns/.test(css)
  || !/@media \(max-width: 900px\)/.test(css)
  || !/main\.workspace[^}]*overflow: auto/.test(css)) {
  throw new Error("The three-pane workspace lacks desktop or internal-scroll responsive rules");
}
for (const feature of ["captureSource", "withAppliedInputs", "designPoints", "drawReferenceUnderlay", "drawInternalPoints", "decorateRange"]) {
  if (!workspace.includes(`function ${feature}(`)) throw new Error(`Missing workspace behavior: ${feature}`);
}
if (!/APP_VERSION = "0.3"/.test(app)) throw new Error("Application version is not 0.3");

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) throw new Error(`Duplicate HTML ids: ${[...new Set(duplicates)].join(", ")}`);

console.log("Physical vocal-tract workspace static checks passed");
