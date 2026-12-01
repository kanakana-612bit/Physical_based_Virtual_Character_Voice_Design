// Run with Playwright available on NODE_PATH. No model, network, or GPU required.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CVD_BROWSER_CHANNEL ? { channel: process.env.CVD_BROWSER_CHANNEL } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(/^https?:/, route => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"Offline UI test"}' }));
    await page.goto(pathToFileURL(path.join(root, "index.html")).href);
    await page.waitForFunction(() => Boolean(window.CVD_WORKSPACE), { timeout: 30000 });
    await page.waitForTimeout(300);
    assert.deepEqual(errors, [], "No startup errors");
    fs.mkdirSync(path.join(root, "tmp"), { recursive: true });
    await page.screenshot({ path: path.join(root, "tmp/ui03-setup.png") });
    await page.locator('[data-tab-target="physicalModelTab"]').first().click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(root, "tmp/ui03-physical.png") });
    console.log("Startup and physical workspace rendered", JSON.stringify(errors));
    if (process.argv.includes("--visual-only")) return;

    const before = await page.evaluate(() => ({ geometry: JSON.stringify(state.vocalTractGeometry), center: state.constraints.vocal_tract_length_cm.center, revision: state.analysisRevision }));
    const designBefore = await page.evaluate(() => ({ geometry: JSON.stringify(buildVocalTractGeometry()), profile: voiceControlProfileContext() }));
    await page.locator('[data-tab-target="setupTab"]').first().click();
    await page.locator("#heightInput").fill("175");
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), true);
    assert.equal(await page.locator("#saveProjectBtn").isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => ({ geometry: JSON.stringify(state.vocalTractGeometry), center: state.constraints.vocal_tract_length_cm.center, revision: state.analysisRevision })), before);
    assert.deepEqual(await page.evaluate(() => ({ geometry: JSON.stringify(buildVocalTractGeometry()), profile: voiceControlProfileContext() })), designBefore,
      "Geometry and intermediate controls use the applied reference while observations are pending");
    await page.locator("#discardReferenceBtn").click();
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), false);
    await page.locator("#heightInput").fill("175");
    await page.locator("#applyReferenceBtn").click();
    assert.equal(await page.evaluate(() => state.analysisRevision), before.revision + 1);
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), false);

    await page.locator("#bodyImageCanvas").evaluate(canvas => canvas.scrollIntoView({ block: "start" }));
    const dragPoint = await page.evaluate(() => {
      const [key, point] = Object.entries(state.landmarks.body)[0];
      const canvas = els.bodyImageCanvas; const rect = canvas.getBoundingClientRect();
      return { key, x: rect.left + point.x / canvas.width * rect.width, y: rect.top + point.y / canvas.height * rect.height };
    });
    await page.mouse.move(dragPoint.x, dragPoint.y); await page.mouse.down();
    await page.mouse.move(dragPoint.x + 9, dragPoint.y + 12, { steps: 3 });
    const dragState = await page.evaluate(key => ({ key: state.drag?.key, point: state.landmarks.body[key], cursor: state.cursor.point,
      css: getComputedStyle(els.bodyImageCanvas).cursor }), dragPoint.key);
    assert.equal(dragState.key, dragPoint.key);
    assert.deepEqual(dragState.point, dragState.cursor, "Landmark and absolute-pointer reticle share coordinates");
    assert.equal(dragState.css, "none");
    await page.mouse.up();
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), true);
    await page.locator("#discardReferenceBtn").click();

    const external = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(state.landmarks.profile).filter(([key]) => !window.CVD_WORKSPACE.isInternalPoint(key)))));
    await page.locator('[data-tab-target="physicalModelTab"]').first().click();
    const internalX = Number(await page.locator("#internalPointX").inputValue());
    await page.locator("#internalPointX").fill(String(internalX + 0.5));
    await page.locator("#internalPointX").press("Tab");
    assert.equal(await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(state.landmarks.profile).filter(([key]) => !window.CVD_WORKSPACE.isInternalPoint(key))))), external);
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), false);

    // Synthetic color image; no user images, recordings, or personal data in test artifacts.
    await page.locator("#physicalSagittalCanvas").evaluate(canvas => canvas.scrollIntoView({ block: "start" }));
    const internalDrag = await page.evaluate(() => {
      const canvas = els.physicalSagittalCanvas; const rect = canvas.getBoundingClientRect();
      const scale = Math.min((canvas.width - 36) / 720, (canvas.height - 34) / 560);
      const point = state.landmarks.profile.profile_hyoid;
      return { original: { ...point }, x: rect.left + ((canvas.width - 720 * scale) / 2 + point.x * scale) / canvas.width * rect.width,
        y: rect.top + ((canvas.height - 560 * scale) / 2 + point.y * scale) / canvas.height * rect.height };
    });
    await page.mouse.move(internalDrag.x, internalDrag.y); await page.mouse.down();
    await page.mouse.move(internalDrag.x + 7, internalDrag.y + 5, { steps: 2 });
    await page.screenshot({ path: path.join(root, "tmp/ui03-internal-drag.png") });
    await page.mouse.up();
    assert.notDeepEqual(await page.evaluate(() => state.landmarks.profile.profile_hyoid), internalDrag.original);
    assert.equal(await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(state.landmarks.profile).filter(([key]) => !window.CVD_WORKSPACE.isInternalPoint(key))))), external);
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), false);

    await page.evaluate(async () => {
      const canvas = document.createElement("canvas"); canvas.width = 720; canvas.height = 560;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = "#d52d61"; ctx.fillRect(0, 0, 720, 560);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await loadImage(new File([blob], "synthetic-reference.png", { type: "image/png" }), "profile");
    });
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), true);
    const beforeImage = await page.locator("#physicalSagittalCanvas").screenshot();
    await page.locator("#applyReferenceBtn").click();
    await page.waitForTimeout(100);
    const afterImage = await page.locator("#physicalSagittalCanvas").screenshot();
    assert.notDeepEqual(beforeImage, afterImage, "Reference overlay updates only on apply");
    const imagePixel = await page.evaluate(() => Array.from(els.profileImageCanvas.getContext("2d").getImageData(30, 30, 1, 1).data));
    assert.ok(imagePixel[0] > imagePixel[1] * 2, "Loaded reference stays in color");
    await page.locator("#showDesignReference").uncheck();
    assert.notDeepEqual(await page.locator("#physicalSagittalCanvas").screenshot(), afterImage, "Overlay can be hidden");
    await page.locator("#showDesignReference").check();

    await page.locator("#vocalTractProfileSlidersGroup summary").click();
    const vtlInput = page.locator("#constraint-vocal_tract_length_cm");
    if (!(await vtlInput.isVisible())) await page.locator("#vocalTractProfileSlidersGroup summary").click();
    const vtl = await vtlInput.inputValue();
    await vtlInput.focus(); await vtlInput.press("ArrowRight");
    assert.notEqual(await vtlInput.inputValue(), vtl, "Native range keyboard editing remains available");
    const sliderState = await page.evaluate(() => ({ c: state.constraints.vocal_tract_length_cm.center, r: state.constraints.vocal_tract_length_cm.resting_anatomical_state.value }));
    assert.equal(sliderState.c, sliderState.r, "Center/resting semantics preserved");

    const roundTrip = await page.evaluate(() => {
      const original = buildExport();
      applyProfile(original);
      const loaded = buildExport();
      return { originalKeys: Object.keys(original), loadedKeys: Object.keys(loaded), version: loaded.app_version,
        originalAnchor: original.voice_control_profile.identity_anchor, loadedAnchor: loaded.voice_control_profile.identity_anchor,
        originalFunctions: original.voice_control_profile.control_functions, loadedFunctions: loaded.voice_control_profile.control_functions,
        schema: loaded.schema_version, internal: loaded.landmarks.profile.profile_hyoid, expected: original.landmarks.profile.profile_hyoid };
    });
    assert.deepEqual(roundTrip.loadedKeys, roundTrip.originalKeys);
    assert.deepEqual(roundTrip.loadedAnchor, roundTrip.originalAnchor, "Voice identity targets survive profile round-trip");
    assert.deepEqual(roundTrip.loadedFunctions, roundTrip.originalFunctions);
    assert.deepEqual(roundTrip.internal, roundTrip.expected);
    assert.equal(roundTrip.version, "0.3");
    assert.equal(roundTrip.schema, "character_voice_designer_0.1");

    for (const tab of ["setupTab", "physicalModelTab", "vowelTab", "consonantTab", "seedSearchTab", "speakerTrainingTab", "finalPreviewTab", "experimentTab", "referenceTab"]) {
      await page.evaluate(tab => setActiveTab(tab), tab);
      await page.waitForTimeout(40);
      assert.equal(await page.locator(`#${tab}`).isVisible(), true, tab);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${tab} horizontal overflow`);
      await page.screenshot({ path: path.join(root, `tmp/ui03-${tab}.png`) });
    }
    const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map(el => el.id));
    assert.equal(new Set(ids).size, ids.length, "No cloned duplicate IDs");
    for (const width of [1280, 1024, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.evaluate(() => setActiveTab("physicalModelTab"));
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `width=${width}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true, `page scrolling width=${width}`);
      await page.screenshot({ path: path.join(root, `tmp/ui03-${width}.png`) });
    }
    await page.locator('[data-mobile-pane="inspector"]').click();
    assert.equal(await page.locator("#internalPointSelect").isVisible(), true);
    await page.locator('[data-mobile-pane="tree"]').click();
    assert.equal(await page.locator("#parameterSearch").isVisible(), true);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.evaluate(() => setActiveTab("physicalModelTab"));
    // Short injected samples test UI routing without extra physical synthesis.
    const routing = await page.evaluate(async () => {
      const vowelRenderer = synthesizeVowel, nasalRenderer = synthesizeSyllable;
      const calls = [];
      try {
        synthesizeVowel = token => { calls.push(`vowel:${token}`); return { samples: new Float32Array(480), sampleRate: currentOutputSampleRate() }; };
        synthesizeSyllable = token => { calls.push(`nasal:${token}`); return { samples: new Float32Array(480), sampleRate: currentOutputSampleRate() }; };
        setActiveTab("consonantTab"); els.nasalTokenSelect.value = "ni";
        await window.CVD_WORKSPACE.play();
        setActiveTab("vowelTab"); els.vowelSelect.value = "e";
        await window.CVD_WORKSPACE.play();
        const auto = document.getElementById("autoRegeneratePreview");
        const defaultAuto = auto.checked;
        document.getElementById("physicalPreviewAudio").pause();
        els.vowelSelect.value = "u"; draw();
        await new Promise(resolve => setTimeout(resolve, 950));
        const noAutoCalls = calls.length;
        auto.checked = true; auto.dispatchEvent(new Event("change"));
        await new Promise(resolve => setTimeout(resolve, 120));
        const paused = document.getElementById("physicalPreviewAudio").paused;
        auto.checked = false; auto.dispatchEvent(new Event("change"));
        return { calls, defaultAuto, noAutoCalls, paused, rate: currentOutputSampleRate(), ready: document.getElementById("physicalPreviewAudio").src.startsWith("blob:") };
      } finally { synthesizeVowel = vowelRenderer; synthesizeSyllable = nasalRenderer; els.vowelSelect.value = "a"; draw(); }
    });
    assert.deepEqual(routing.calls, ["nasal:ni", "vowel:e", "vowel:u"]); assert.equal(routing.ready, true);
    assert.equal(routing.defaultAuto, false); assert.equal(routing.noAutoCalls, 2);
    assert.equal(routing.paused, true, "Automatic regeneration does not start playback");
    await page.evaluate(() => setActiveTab("physicalModelTab"));
    if (process.argv.includes("--synthesize")) {
      await page.locator("#regeneratePreviewBtn").click();
      await page.waitForFunction(() => document.getElementById("auditionStatus").textContent === "生成済み", null, { timeout: 180000 });
      const wav = await page.evaluate(async () => {
        const bytes = await state.lastWav.arrayBuffer(); const view = new DataView(bytes);
        return { bytes: bytes.byteLength, rate: view.getUint32(24, true), src: document.getElementById("physicalPreviewAudio").src };
      });
      assert.equal(wav.rate, 44100); assert.ok(wav.bytes > 1000); assert.ok(wav.src.startsWith("blob:"));
      console.log("Representative /a/ WAV:", wav.bytes, "bytes", wav.rate, "Hz");
    }
    assert.deepEqual(errors, [], "No unhandled browser exceptions");
    console.log("UI 0.3 browser checks passed (no GPU/TTS generation)");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
