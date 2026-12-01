// Loads app.js of this repository into the current Node process, together with the
// comparison baselines and a fixed synthetic test profile. Shared by every script here.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const REPO = path.resolve(__dirname, "..", "..");
const DATA_FILES = ["reference_data.js", "local_pdf_growth_priors.js", "prior_resolver.js",
  "project_package.js", "landmark_schema.js", "voice_control_profile.js"];

function run(file) {
  vm.runInThisContext(fs.readFileSync(file, "utf8"), { filename: file });
}

// SHA-256 of a file with line endings normalised, so Windows checkouts give the same value.
function sourceSha256(file) {
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  return crypto.createHash("sha256").update(text).digest("hex");
}

// oversampling: internal time/space factor (the app's default is 2)
// before:       code evaluated after app.js is loaded and before the first analysis,
//               typically to swap a function for its baseline
function loadApp({ oversampling = 2, before = "" } = {}) {
  run(path.join(__dirname, "browser_mocks.js"));
  globalThis.CVD_PHYSICAL_TUBE_OVERSAMPLING = oversampling;
  for (const file of DATA_FILES) run(path.join(REPO, file));
  const appFile = path.join(REPO, "app.js");
  vm.runInThisContext(fs.readFileSync(appFile, "utf8").replace(/\ninit\(\);\s*$/, ""), { filename: appFile });
  run(path.join(__dirname, "baseline.js"));
  if (before) vm.runInThisContext(before);
  vm.runInThisContext(`
    els.heightInput.value = 158; els.sexInput.value = "female"; els.primaryLanguageInput.value = "ja-JP";
    els.phoneticTargetProfileInput.value = "ja_JP_standard_neutral_aggregate_0_1";
    els.ageInput.value = 17; els.weightInput.value = 47; els.populationInput.value = "General";
    els.referenceImageStyleInput.value = "illustration"; els.dataSourceInput.value = "public_default";
    els.globalImageWeight.value = 0.7; els.profileDirectionInput.value = "right"; els.vowelSelect.value = "a";
    runBasicAnalysis();`);
  run(path.join(__dirname, "test_profile.js"));
}

module.exports = { REPO, loadApp, sourceSha256 };
