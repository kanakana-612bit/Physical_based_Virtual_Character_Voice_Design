// Run with Playwright available on NODE_PATH. No model, network, or GPU required.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");

async function checkSpeakerProfiles(browser) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  try {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(/^https?:/, route => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
    await page.goto(pathToFileURL(path.join(root, "index.html")).href);
    const tree = page.locator(".studio-tree"), profile = tree.locator("#speakerProfileButton");
    const name = tree.locator("#projectTitleInput"), save = tree.locator("#saveProjectBtn");
    const dialog = page.locator("#speakerProfileDialog"), file = tree.locator("#loadProjectInput");
    const choose = async button => {
      const [picker] = await Promise.all([page.waitForEvent("filechooser"), button.click()]);
      assert.equal(await picker.element().getAttribute("id"), "loadProjectInput");
      return picker;
    };
    const expectName = async title => page.waitForFunction(title =>
      document.getElementById("projectTitleInput").value === title && !document.getElementById("speakerProfileDialog").open, title);
    await tree.getByRole("button", { name: "プロフィールを読み込む", exact: true }).waitFor();
    assert.ok(await name.isVisible() && await save.isVisible());
    await page.locator('#stageTree [data-tab-target="physicalModelTab"]').click();
    for (const label of ["構音空間", "伝達特性・音響"]) assert.equal(await tree.getByRole("button", { name: label, exact: true }).count(), 0);
    const firstPicker = await choose(profile);
    await firstPicker.setFiles([]);
    assert.equal(await dialog.isVisible(), false);

    const legacy = { schema_version: "character_voice_designer_0.1", project: { title: "画像のない話者" }, inputs: { height_cm: 171 } };
    const jsonFile = { name: "profile.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(legacy)) };
    await (await choose(profile)).setFiles(jsonFile);
    await expectName(legacy.project.title);
    await tree.getByRole("button", { name: "話者プロフィールを開く", exact: true }).waitFor();
    assert.ok(await profile.locator(".speaker-avatar-fallback").isVisible());
    await profile.click();
    const continueEditing = dialog.getByRole("button", { name: "編集を続行する", exact: true });
    const load = dialog.getByRole("button", { name: "別のプロフィールを読み込む", exact: true });
    const create = dialog.getByRole("button", { name: "新規プロフィールを作成する", exact: true });
    assert.equal(await dialog.getByRole("button").count(), 3);
    await (await choose(load)).setFiles([]);
    // Native cancellation is a separate file-input event from selecting an empty list.
    await file.dispatchEvent("cancel");
    await dialog.waitFor({ state: "visible" });
    assert.equal(await name.inputValue(), legacy.project.title);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    // The original project format stores a plain profile plus an optional image manifest.
    const zip = await page.evaluate(async () => {
      const face = document.createElement("canvas"); face.width = 12; face.height = 16;
      const ctx = face.getContext("2d"); ctx.fillStyle = "#c54c87"; ctx.fillRect(0, 0, 12, 16);
      const image = await new Promise(resolve => face.toBlob(resolve, "image/png"));
      const title = "画像のある話者", path = "images/head_neck_front.png";
      const entries = [
        { name: "manifest.json", data: JSON.stringify({ schema_version: "character_voice_designer_project_0.1", title,
          profile: "profile.json", images: { face: { path, original_name: "face.png", mime_type: "image/png" } } }) },
        { name: "profile.json", data: JSON.stringify({ schema_version: "character_voice_designer_0.1", project: { title }, inputs: { height_cm: 168 } }) },
        { name: path, data: image },
      ];
      return Array.from(new Uint8Array(await (await projectPackage.createZip(entries)).arrayBuffer()));
    });
    await profile.click();
    await (await choose(load)).setFiles({ name: "legacy.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
    await expectName("画像のある話者");
    await profile.locator("img.speaker-portrait").waitFor();
    assert.equal(await profile.locator("img.speaker-portrait").evaluate(async img => { await img.decode(); return img.naturalWidth; }), 12);

    const edited = "編集した話者";
    await name.fill(edited);
    await profile.click();
    await dialog.getByText(edited, { exact: true }).waitFor();
    await continueEditing.click();
    assert.equal(await name.inputValue(), edited);
    assert.equal(await page.locator("#heightInput").inputValue(), "168");
    const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
    assert.ok(download.suggestedFilename().includes(edited) && download.suggestedFilename().endsWith(".zip"));
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    await file.setInputFiles(jsonFile);
    await expectName(legacy.project.title);
    await profile.locator(".speaker-avatar-fallback").waitFor();
    assert.equal(await profile.locator("img.speaker-portrait:visible").count(), 0, "A profile without a face clears the previous portrait");
    await file.setInputFiles({ name: "saved.zip", mimeType: "application/zip", buffer: Buffer.concat(chunks) });
    await expectName(edited);
    await profile.locator("img.speaker-portrait").waitFor();
    assert.equal(await page.locator("#heightInput").inputValue(), "168");

    await profile.click();
    page.once("dialog", prompt => prompt.dismiss());
    await create.click();
    assert.equal(await name.inputValue(), edited);
    page.once("dialog", prompt => prompt.accept());
    await create.click();
    await expectName("voice_profile");
    await tree.getByRole("button", { name: "プロフィールを読み込む", exact: true }).waitFor();
    assert.ok(await page.locator("#setupTab").isVisible());
    const selectedFace = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
    await page.locator("#faceImageInput").setInputFiles({ name: "selected.png", mimeType: "image/png", buffer: Buffer.from(selectedFace, "base64") });
    await tree.getByRole("button", { name: "話者プロフィールを開く", exact: true }).waitFor();
    await profile.locator("img.speaker-portrait").waitFor();
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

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
    const designCanvas = page.locator("#physicalModelTab #physicalSagittalCanvas");
    assert.equal(await page.locator("#setupTab #physicalSagittalCanvas").count(), 0);
    await page.locator('[data-tab-target="physicalModelTab"]').first().click();
    assert.equal(await page.getByRole("heading", { name: "構音空間プレビュー", exact: true }).isVisible(), true);
    await page.waitForTimeout(200);
    const checkPhysicalPlots = async () => {
      const panelWidth = await page.locator("#physicalModelTab").evaluate(panel => panel.clientWidth);
      const grid = await page.locator("#physicalModelTab .physical-card-grid").boundingBox();
      assert.ok(Math.abs(grid.width - panelWidth) <= 1, "Physical cards fill the model panel");
      const cards = {};
      for (const surface of await page.locator("#physicalModelTab .graph-surface").all()) {
        const dimensions = await surface.evaluate(element => {
          const canvas = element.querySelector("canvas");
          const svg = element.querySelector(".plot-labels");
          const { width, height } = canvas.getBoundingClientRect();
          const fontSizes = Array.from(svg.querySelectorAll("text"), label => {
            const transform = label.getScreenCTM();
            return parseFloat(getComputedStyle(label).fontSize) * Math.hypot(transform.c, transform.d);
          });
          return { id: canvas.id, card: canvas.closest("section").getBoundingClientRect().toJSON(),
            fits: width <= element.closest(".graph-viewport").clientWidth + 1,
            fontSizes, displayedRatio: width / height, logicalRatio: svg.viewBox.baseVal.width / svg.viewBox.baseVal.height };
        });
        assert.ok(dimensions.fits, `${dimensions.id} fits without sideways scrolling`);
        assert.ok(dimensions.fontSizes.length > 0 && Math.min(...dimensions.fontSizes) >= 9.5,
          `${dimensions.id} has legible vector labels`);
        assert.ok(Math.abs(dimensions.displayedRatio / dimensions.logicalRatio - 1) < 0.01, dimensions.id);
        cards[dimensions.id] = dimensions.card;
      }
      return cards;
    };
    const { physicalSagittalCanvas: shape, physicalAreaCanvas: area, physicalTransferCanvas: transfer,
      physicalGlottalCanvas: glottal, physicalStageSpectrumCanvas: spectrum, physicalCrossSectionCanvas: sections } = await checkPhysicalPlots();
    assert.ok(shape.right <= area.left && Math.abs(shape.top - area.top) < 1 && shape.bottom > spectrum.top,
      "The sagittal preview occupies the left column beside the compact plots");
    assert.ok(area.bottom <= transfer.top && Math.abs(transfer.top - glottal.top) < 1 && transfer.right <= glottal.left);
    assert.ok(Math.max(transfer.bottom, glottal.bottom) <= spectrum.top && spectrum.bottom <= sections.top);
    for (const wide of [area, spectrum, sections]) {
      assert.ok(Math.abs(wide.left - transfer.left) < 1 && Math.abs(wide.right - glottal.right) < 1,
        "Area, spectrum and cross sections span the right column");
    }
    await page.screenshot({ path: path.join(root, "tmp/ui03-physical.png") });
    console.log("Startup and physical workspace rendered", JSON.stringify(errors));
    if (process.argv.includes("--visual-only")) return;
    await checkSpeakerProfiles(browser);

    const areaCanvas = page.locator("#physicalAreaCanvas");
    for (const [mode, button] of [["width", "#physicalEditWidthModeBtn"], ["area", "#physicalEditAreaModeBtn"]]) {
      await page.locator(button).click();
      const position = await areaCanvas.evaluate(canvas => {
        const { plot } = state.physicalAreaTuningPlot;
        const { width, height } = plotSize(canvas);
        const rect = canvas.getBoundingClientRect();
        return { x: plot.right * rect.width / width, y: plot.bottom * rect.height / height };
      });
      await areaCanvas.click({ position });
      const lip = await page.evaluate(mode => {
        const points = mode === "width" ? normalizedWidthTuningPoints() : normalizedAreaTuningPoints();
        const selection = state.selectedTractTuningHandle;
        return { mode: selection?.mode, position: points[selection?.handleIndex]?.position, gain: points.at(-1).gain };
      }, mode);
      assert.equal(lip.mode, mode);
      assert.equal(lip.position, 1, "Clicking the displayed lip endpoint selects the lip");
      assert.ok(lip.gain < 1, "The low end of the plot reduces the lip dimension");
    }
    await page.evaluate(() => resetAreaTuning());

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

    const bodyImage = page.locator("#bodyImageCanvas");
    const loadStripedBody = (width, height) => page.evaluate(async ([width, height]) => {
      const image = document.createElement("canvas");
      image.width = width; image.height = height;
      const ctx = image.getContext("2d");
      ctx.fillStyle = "#ff0000"; ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#00ff00"; ctx.fillRect(width / 8, 0, width * 3 / 4, height);
      const blob = await new Promise(resolve => image.toBlob(resolve));
      await loadImage(new File([blob], "striped-body.png", { type: "image/png" }), "body");
    }, [width, height]);
    const frame = page.locator(".canvas-stack").filter({ has: bodyImage });
    const checkCardAlignment = async () => {
      const grid = page.locator("#setupTab .preview-layout");
      const body = grid.locator(".body-preview-row .preview-card");
      const heads = grid.locator(".head-preview-grid .preview-card");
      const [left, front, side, image, header] = await Promise.all([
        body.boundingBox(), heads.first().boundingBox(), heads.last().boundingBox(),
        frame.boundingBox(), body.locator(".preview-card-head").boundingBox(),
      ]);
      assert.ok(Math.abs(left.y - front.y) < 1, "Body and front head cards begin together");
      assert.ok(Math.abs(left.y + left.height - side.y - side.height) < 1, "Body card ends with the side head card");
      const key = body.locator(".landmark-label-key:visible");
      const imageBottom = await key.count() ? (await key.boundingBox()).y : left.y + left.height - 1;
      assert.ok(Math.abs(image.y - header.y - header.height) < 2, "The image begins below its controls");
      assert.ok(Math.abs(image.y + image.height - imageBottom) < 2, "The viewport fills the space above the landmark key or bottom border");
    };
    const checkFittedImage = async (width, height) => {
      const [clip, photo, plane, markers] = await Promise.all([frame.boundingBox(), frame.locator("img").boundingBox(),
        bodyImage.boundingBox(), page.locator("#bodyModelCanvas").boundingBox()]);
      assert.ok(Math.abs(photo.y - clip.y) < 1 && Math.abs(photo.height - clip.height) < 1, "The entire image height fills the viewport");
      assert.ok(Math.abs(photo.width - width / height * clip.height) < 1);
      assert.ok(Math.abs(photo.x + photo.width / 2 - clip.x - clip.width / 2) < 1, "Image is centered horizontally");
      const calibrationScale = Math.min(720 / width, 560 / height);
      const displayScale = photo.height / (height * calibrationScale);
      assert.ok(Math.abs(plane.width - 720 * displayScale) < 1 && Math.abs(plane.height - 560 * displayScale) < 1);
      assert.ok(Math.abs(plane.x + plane.width / 2 - photo.x - photo.width / 2) < 1);
      assert.ok(Math.abs(plane.y + plane.height / 2 - photo.y - photo.height / 2) < 1);
      assert.deepEqual(markers, plane, "Landmarks and pointer coordinates share the calibrated image plane");
      assert.deepEqual(await frame.locator(".plot-labels").last().boundingBox(), plane, "Labels use the same plane as the landmarks");
      return { clip, photo };
    };
    const edgeColors = async () => {
      const png = await frame.screenshot();
      return page.evaluate(async url => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d");
        ctx.drawImage(image, 0, 0);
        return [2, image.width - 3].map(x => Array.from(ctx.getImageData(x, Math.floor(image.height / 2), 1, 1).data).slice(0, 3));
      }, `data:image/png;base64,${png.toString("base64")}`);
    };
    await loadStripedBody(240, 960);
    await checkCardAlignment();
    const portrait = await checkFittedImage(240, 960);
    assert.ok(portrait.photo.width < portrait.clip.width, "A narrow image leaves space on both sides");
    await loadStripedBody(1200, 600);
    const landscape = await checkFittedImage(1200, 600);
    assert.ok(landscape.photo.width > landscape.clip.width, "A wide image overflows on both sides");
    const previous = await page.locator("#setupTab .preview-layout").evaluate(grid => {
      const available = grid.clientWidth - parseFloat(getComputedStyle(grid).columnGap);
      // The original desktop grid used 1.85fr / 1fr and 1px borders around each image.
      return { bodyWidth: available * 1.85 / 2.85 - 2, headWidth: available / 2.85 - 2 };
    });
    assert.ok(Math.abs(landscape.clip.width - previous.bodyWidth * 0.7) < 3);
    assert.deepEqual(await edgeColors(), [[0, 255, 0], [0, 255, 0]]);
    for (const id of ["faceImageCanvas", "profileImageCanvas"]) {
      assert.ok((await page.locator(`#${id}`).boundingBox()).width > previous.headWidth + previous.bodyWidth * 0.25);
    }
    const bodyZoom = page.getByRole("button", { name: "全身正面を拡大", exact: true });
    await bodyZoom.click();
    assert.deepEqual(await page.locator("#bodyModelCanvas").boundingBox(), await bodyImage.boundingBox());
    assert.deepEqual(await edgeColors(), [[255, 0, 0], [255, 0, 0]]);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !els.bodyImageCanvas.closest("dialog"));
    assert.deepEqual(await edgeColors(), [[0, 255, 0], [0, 255, 0]], "Closing the zoom restores the crop");

    await frame.evaluate(element => element.scrollIntoView({ block: "start" }));
    const dragPoint = await page.evaluate(() => {
      const key = "chin", point = state.landmarks.body[key];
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

    await designCanvas.evaluate(canvas => canvas.scrollIntoView({ block: "start" }));
    const internalDrag = await page.evaluate(() => {
      const canvas = els.physicalSagittalCanvas; const rect = canvas.getBoundingClientRect();
      const { width, height } = plotSize(canvas);
      const scale = Math.min((width - 36) / 720, (height - 34) / 560);
      const point = state.landmarks.profile.profile_hyoid;
      return { original: { ...point }, x: rect.left + ((width - 720 * scale) / 2 + point.x * scale) / width * rect.width,
        y: rect.top + ((height - 560 * scale) / 2 + point.y * scale) / height * rect.height };
    });
    await page.mouse.move(internalDrag.x, internalDrag.y); await page.mouse.down();
    await page.mouse.move(internalDrag.x + 7, internalDrag.y + 5, { steps: 2 });
    await page.screenshot({ path: path.join(root, "tmp/ui03-internal-drag.png") });
    await page.mouse.up();
    assert.notDeepEqual(await page.evaluate(() => state.landmarks.profile.profile_hyoid), internalDrag.original);
    assert.equal(await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(state.landmarks.profile).filter(([key]) => !window.CVD_WORKSPACE.isInternalPoint(key))))), external);
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), false);

    // Synthetic color reference for the design overlay.
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas"); canvas.width = 720; canvas.height = 560;
      const ctx = canvas.getContext("2d"); ctx.fillStyle = "#d52d61"; ctx.fillRect(0, 0, 720, 560);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      await loadImage(new File([blob], "synthetic-reference.png", { type: "image/png" }), "profile");
    });
    assert.equal(await page.evaluate(() => window.CVD_WORKSPACE.hasPendingReference()), true);
    const beforeImage = await designCanvas.screenshot();
    await page.locator("#applyReferenceBtn").click();
    await page.waitForTimeout(100);
    const afterImage = await designCanvas.screenshot();
    assert.notDeepEqual(beforeImage, afterImage, "Reference overlay updates only on apply");
    const imagePixel = await page.evaluate(() => Array.from(els.profileImageCanvas.getContext("2d").getImageData(30, 30, 1, 1).data));
    assert.ok(imagePixel[0] > imagePixel[1] * 2, "Loaded reference stays in color");
    await page.locator("#showDesignReference").uncheck();
    assert.notDeepEqual(await designCanvas.screenshot(), afterImage, "Overlay can be hidden");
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

    const liveButton = page.locator("#liveVowelPreviewBtn");
    const consonantSelect = page.locator("#floatingPreviewDock #consonantSelect");
    for (const tab of ["setupTab", "physicalModelTab", "vowelTab", "consonantTab", "seedSearchTab", "speakerTrainingTab", "finalPreviewTab", "experimentTab", "referenceTab"]) {
      await page.evaluate(tab => setActiveTab(tab), tab);
      await page.waitForTimeout(40);
      assert.equal(await page.locator(`#${tab}`).isVisible(), true, tab);
      assert.equal(await liveButton.isVisible(), ["physicalModelTab", "vowelTab"].includes(tab), `${tab} live vowel control`);
      assert.equal(await consonantSelect.isVisible(), tab === "consonantTab", `${tab} target consonant`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${tab} horizontal overflow`);
      await page.screenshot({ path: path.join(root, `tmp/ui03-${tab}.png`) });
    }
    const ids = await page.evaluate(() => [...document.querySelectorAll("[id]")].map(el => el.id));
    assert.equal(new Set(ids).size, ids.length, "No cloned duplicate IDs");
    const checkVowelCards = async (stacked) => {
      await page.evaluate(() => setActiveTab("vowelTab"));
      await page.waitForSelector("#vowelFormantView [data-estimate]");
      assert.equal(await page.locator("#vowelFormantView [data-reference]").count(), 5);
      const boxes = await page.locator(".vowel-design-card").evaluateAll(cards => cards.map(c => c.getBoundingClientRect().toJSON()));
      const [shape, area, scope, formants, frequency] = boxes;
      if (stacked) {
        assert.ok(shape.bottom <= area.top && area.bottom <= scope.top && scope.bottom <= frequency.top && frequency.bottom <= formants.top);
      } else {
        assert.ok(shape.right <= area.left && area.bottom <= scope.top && Math.abs(shape.bottom - scope.bottom) < 1);
        assert.ok(shape.bottom <= formants.top && formants.right <= frequency.left && Math.abs(formants.top - frequency.top) < 1);
      }
      const [spectrum, mel] = await Promise.all(["#vowelSpectrumPlot", "#vowelMelPlot"].map(id => page.locator(id).boundingBox()));
      assert.ok(spectrum.y + spectrum.height <= mel.y && spectrum.x === mel.x && spectrum.width === mel.width);
      assert.equal(await page.locator("#vowelTab .vowel-signal-axes").count(), 3);
      const frequencyAxes = page.locator("#vowelSpectrumPlot + svg");
      const levelAxis = await frequencyAxes.locator("text").evaluateAll(labels => {
        const levelX = labels.find(label => label.textContent === "−40")?.getAttribute("x");
        return labels.filter(label => label.getAttribute("x") === levelX && /^[−\d]+$/.test(label.textContent)).map(label => label.textContent);
      });
      assert.deepEqual(levelAxis, ["0", "−40", "−80"]);
      for (const label of ["dBFS", "12 kHz"]) assert.equal(await frequencyAxes.getByText(label, { exact: true }).count(), 1);
      assert.deepEqual(await page.locator("#vowelMelPlot + svg text").allTextContents(), ["0 s", "−1.5 s", "−3 s"]);
      const key = frequencyAxes.locator(".vowel-spectrum-key");
      assert.equal(await key.getAttribute("fill"), "url(#vowelSpectrumLevelRamp)");
      const ramp = frequencyAxes.locator("#vowelSpectrumLevelRamp");
      assert.equal(await ramp.evaluate(gradient => gradient.x1.baseVal.value === gradient.x2.baseVal.value &&
        gradient.y1.baseVal.value > gradient.y2.baseVal.value && gradient.querySelectorAll("stop").length >= 2), true,
        "The colour key increases from the lower to the upper end of the dBFS scale");
      const keyBox = await key.boundingBox();
      assert.ok(keyBox.height > keyBox.width && keyBox.x >= spectrum.x);

      const [upperTicks, lowerTicks] = await page.evaluate(() => {
        // Inspect the actual vertical grid strokes even when the mel history is still empty.
        return ["vowelSpectrumPlot", "vowelMelPlot"].map(id => {
          const canvas = document.getElementById(id), ctx = canvas.getContext("2d");
          const { moveTo, lineTo } = ctx;
          let lastX, lastY;
          const ticks = [];
          ctx.moveTo = (x, y) => { lastX = x; lastY = y; moveTo.call(ctx, x, y); };
          ctx.lineTo = (x, y) => {
            if (lastX === x && y - lastY > canvas.clientHeight / 2) ticks.push(x);
            lastX = x; lastY = y; lineTo.call(ctx, x, y);
          };
          try { vowelSignalMonitor.sync(); } finally { delete ctx.moveTo; delete ctx.lineTo; }
          return ticks;
        });
      });
      assert.ok(upperTicks.length >= 2 && keyBox.x + keyBox.width < spectrum.x + upperTicks[0],
        "The colour key sits in the spectrum's left margin");
      assert.deepEqual(lowerTicks, upperTicks, "Frequency gridlines and both plot edges align across the two canvases");
    };
    await checkVowelCards(false);
    const waveformCard = page.locator(".vowel-scope-card");
    assert.equal(await waveformCard.getByRole("heading", { name: "生成波形", exact: true }).count(), 1);
    const sweepSpeed = waveformCard.getByRole("combobox", { name: /掃引速度.*mm\s*\/\s*sec/i });
    assert.ok(await sweepSpeed.isVisible());
    const axisLabels = waveformCard.locator(".vowel-signal-axes text");
    assert.deepEqual(await axisLabels.allTextContents(), ["+1", "0", "−1"], "The waveform labels show amplitude only");
    assert.equal(await axisLabels.evaluateAll(labels => new Set(labels.map(label => label.getAttribute("x"))).size), 1,
      "No horizontal time tick labels compete with the trace");
    assert.equal(await sweepSpeed.inputValue(), "9000");
    assert.deepEqual(await sweepSpeed.locator("option").evaluateAll(options => options.map(option => Number(option.value))),
      [50, 200, 1000, 5000, 9000, 20000, 50000]);
    const triggerChecks = await page.evaluate(() => {
      const rate = 48000, f0 = 200, period = rate / f0;
      const signal = shift => Float32Array.from({ length: 1600 }, (_, i) => {
        const phase = 2 * Math.PI * (i + shift) / period;
        return 0.3 * Math.sin(phase) + 0.45 * Math.sin(2 * phase + 0.4);
      });
      const original = signal(0);
      const trigger = findVowelSweepTrigger(original, rate, f0, 400, 900, null);
      const base = Math.floor(trigger), fraction = trigger - base;
      const template = Float32Array.from({ length: period }, (_, i) =>
        original[base + i] * (1 - fraction) + original[base + i + 1] * fraction);
      return [31.3, 105.4, 176.7].map(shift => {
        const samples = signal(shift);
        const start = findVowelSweepTrigger(samples, rate, f0, 400, 900, template);
        const difference = start + shift - trigger;
        return { start, phaseError: Math.abs(difference - Math.round(difference / period) * period) };
      });
    });
    for (const { start, phaseError } of triggerChecks) {
      assert.ok(start >= 400 && start <= 900 && phaseError < 1,
        "The sweep starts on the same phase even with two rising crossings per period");
    }

    const sweepViewport = page.locator("#vowelScopeViewport");
    const captureWidths = [];
    for (const rate of [44100, 48000]) {
      await page.evaluate(async rate => {
        // From first to last sample these 200 Hz recordings span exactly half a second.
        const samples = Float32Array.from({ length: rate / 2 + 1 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * 200 * i / rate));
        await playAudioSamples(samples, rate);
      }, rate);
      await page.waitForFunction(() => !sampleAuditions.size && document.querySelector("#vowelSignalStatus").textContent.includes("直前"));
      await sweepSpeed.selectOption("5000");
      const slowWidth = await sweepViewport.evaluate(viewport => viewport.scrollWidth);
      await sweepSpeed.selectOption("20000");
      const fastWidth = await sweepViewport.evaluate(viewport => viewport.scrollWidth);
      // Subtraction removes the fixed axis margins from the two track widths.
      const expectedDifference = 0.5 * (20000 - 5000) * 96 / 25.4;
      assert.ok(Math.abs(fastWidth - slowWidth - expectedDifference) <= 3, "Waveform width follows CSS mm per second");
      captureWidths.push(fastWidth);
    }
    assert.ok(Math.abs(captureWidths[0] - captureWidths[1]) <= 1, "Equal durations at 44.1 and 48 kHz have the same displayed width");
    const visibleTrace = () => waveformCard.locator("#vowelScopePlot").evaluate(canvas => canvas.toDataURL());
    const traceBeforeScroll = await visibleTrace();
    await sweepViewport.evaluate(viewport => { viewport.scrollLeft = 137; });
    await page.evaluate(() => {
      draw();
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await sweepViewport.evaluate(viewport => viewport.scrollLeft), 137,
      "The last generated sweep stays horizontally scrollable at the chosen position after redraw");
    assert.ok(await visibleTrace() !== traceBeforeScroll, "Scrolling shows a different part of the captured PCM");
    await sweepSpeed.selectOption("9000");
    assert.ok(Math.abs(await sweepViewport.evaluate(viewport => viewport.scrollLeft) - 137 * 9000 / 20000) <= 1,
      "Changing sweep speed preserves the manually selected time offset");
    const toneChecks = await page.evaluate(() => [44100, 48000].map(rate => {
      const analysis = createVowelSignalAnalysis(rate);
      const bin = 64, hz = bin * rate / analysis.samples.length;
      for (let i = 0; i < analysis.samples.length; i++) analysis.samples[i] = 0.5 * Math.sin(2 * Math.PI * hz * i / rate);
      analysis.analyzeFrame();
      const peak = analysis.decibels.indexOf(Math.max(...analysis.decibels));
      const band = analysis.melDb.indexOf(Math.max(...analysis.melDb));
      return { peak, level: analysis.decibels[peak], band, expectedBand: signalMelFraction(hz) * (analysis.melDb.length + 1) - 1 };
    }));
    for (const { peak, level, band, expectedBand } of toneChecks) {
      assert.equal(peak, 64);
      assert.ok(Math.abs(level + 6.02) < 0.1 && Math.abs(band - expectedBand) <= 1, "The spectrum and mel bands locate a known half-scale sine");
    }
    const formant = page.locator("#vowelFormantView");
    const point = formant.locator('[data-reference="a"]');
    const originalX = await point.getAttribute("cx");
    await formant.press("ArrowRight");
    await page.waitForFunction(x => document.querySelector('#vowelFormantView [data-reference="a"]').getAttribute("cx") !== x, originalX);
    await page.locator("#vowelFormantReset").click();
    await page.waitForFunction(x => document.querySelector('#vowelFormantView [data-reference="a"]').getAttribute("cx") === x, originalX);
    for (const width of [1280, 1024, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.evaluate(() => setActiveTab("physicalModelTab"));
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `width=${width}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), true, `page scrolling width=${width}`);
      if (width === 390) await checkPhysicalPlots();
      await page.screenshot({ path: path.join(root, `tmp/ui03-${width}.png`) });
      if (width === 390) await checkVowelCards(true);
    }
    await page.evaluate(() => setActiveTab("setupTab"));
    await loadStripedBody(240, 960);
    await checkCardAlignment();
    await checkFittedImage(240, 960);
    const mobileBody = await frame.boundingBox();
    const mobileFace = await page.locator("#faceImageCanvas").boundingBox();
    assert.ok(mobileBody.height > mobileBody.width && mobileFace.x > mobileBody.x + mobileBody.width);
    await bodyZoom.click();
    const mobileZoom = await frame.boundingBox();
    assert.ok(mobileZoom.width > mobileBody.width && mobileZoom.x >= 0 && mobileZoom.x + mobileZoom.width <= 390);
    await page.locator("#sourceZoom").getByRole("button", { name: "閉じる" }).click();
    await page.locator("#discardReferenceBtn").click();
    await page.evaluate(() => setActiveTab("physicalModelTab"));
    await page.locator('[data-mobile-pane="inspector"]').click();
    assert.equal(await page.locator("#internalPointSelect").isVisible(), true);
    await page.locator('[data-mobile-pane="tree"]').click();
    assert.equal(await page.locator("#parameterSearch").isVisible(), true);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.evaluate(() => setActiveTab("physicalModelTab"));
    const startLive = async () => {
      assert.equal(await liveButton.getAttribute("title"), "連続再生");
      await liveButton.click();
      await page.waitForFunction(() => document.getElementById("auditionStatus").textContent !== "連続再生を準備中");
      assert.equal(await page.locator("#auditionStatus").textContent(), "連続再生中");
      assert.equal(await liveButton.getAttribute("title"), "停止");
      assert.equal(await liveButton.getAttribute("aria-pressed"), "true");
    };
    const chooseVowel = async vowel => {
      const chips = page.locator(".physical-vowel-selector");
      await chips.locator(`[data-physical-vowel="${vowel}"]`).click();
      const pressed = chips.locator('[aria-pressed="true"]');
      assert.deepEqual(await pressed.allTextContents(), [`/${vowel}/`], "Only the sounding vowel is highlighted");
      assert.equal(await page.locator("#vowelSelect").inputValue(), vowel);
      const background = element => getComputedStyle(element).backgroundColor;
      assert.notEqual(await pressed.evaluate(background), await chips.locator('[aria-pressed="false"]').first().evaluate(background));
    };
    const selectPreviewVowel = async vowel => {
      await chooseVowel(vowel);
      await page.waitForFunction(vowel => liveVowelSession?.params.vowel === vowel, vowel);
    };
    await startLive();
    await selectPreviewVowel("i");
    const probe = await page.evaluateHandle(() => {
      const { context, node, params } = liveVowelSession;
      const analyser = context.createAnalyser();
      node.connect(analyser);
      return { analyser, node, tubeCount: params.areas.length, start: context.currentTime };
    });
    await page.evaluate(() => { document.getElementById("vocalTractProfileSlidersGroup").open = true; });
    // A single VTL step can leave the discrete tube count and all /i/ coefficients unchanged.
    const fartherEnd = await vtlInput.evaluate(input => {
      const midpoint = (Number(input.min) + Number(input.max)) / 2;
      return input.valueAsNumber > midpoint ? "Home" : "End";
    });
    await vtlInput.press(fartherEnd);
    await page.waitForFunction(({ node, tubeCount }) =>
      liveVowelSession?.node === node && liveVowelSession.params.areas.length !== tubeCount, probe, { timeout: 5000 });
    // Sample the running worklet after a regular preview would have finished.
    await page.waitForFunction(({ analyser, start }) => {
      if (analyser.context.currentTime - start < 2) return false;
      const samples = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(samples);
      return samples.every(Number.isFinite) && samples.some(value => Math.abs(value) > 0.0001);
    }, probe, { timeout: 10000 });
    await probe.dispose();
    await liveButton.click();
    assert.equal(await liveButton.getAttribute("aria-pressed"), "false");
    assert.equal(await liveButton.getAttribute("title"), "連続再生");
    await page.locator('#stageTree [data-tab-target="vowelTab"]').click();
    const stageTitle = page.locator("#currentStageTitle");
    assert.equal(await stageTitle.innerText(), "03 声の確認");
    await startLive();
    for (const vowel of ["u", "o", "e", "a"]) await selectPreviewVowel(vowel);
    await page.waitForFunction(() => /連続再生中.*\/a\//.test(document.getElementById("vowelSignalStatus").textContent));
    await page.waitForFunction(() => {
      const c = document.getElementById("vowelMelPlot");
      const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 1] > data[i] + 30 && data[i + 1] > data[i + 2] + 4) return true;
      }
      return false;
    });
    const tree = page.locator("#sectionTree");
    await tree.getByRole("button", { name: "子音の調整", exact: true }).click();
    assert.equal(await stageTitle.innerText(), "03 声の確認");
    assert.equal(await page.evaluate(() => liveVowelSession), null, "Entering consonant adjustment stops the sustained vowel");
    assert.equal(await liveButton.isHidden(), true);
    assert.equal(await tree.getByRole("button", { name: "子音の調整", exact: true }).evaluate(button => button.nextElementSibling.textContent), "非言語的発声（仮）");
    await tree.getByRole("button", { name: "非言語的発声（仮）", exact: true }).click();
    assert.equal(await stageTitle.innerText(), "03 声の確認");
    assert.equal(await page.locator("#nonverbalTab.active:not([hidden])").count(), 1);
    assert.equal(await page.locator("#nonverbalTab").innerText(), "未実装");
    assert.equal(await page.locator("#floatingPreviewDock").isHidden(), true);
    await tree.getByRole("button", { name: "子音の調整", exact: true }).click();

    const consonantBox = await consonantSelect.boundingBox();
    const vowelsBox = await page.locator(".physical-vowel-selector").boundingBox();
    const playBox = await page.locator("#playSampleButton").boundingBox();
    assert.ok(consonantBox.x + consonantBox.width <= vowelsBox.x && vowelsBox.x + vowelsBox.width <= playBox.x);
    assert.ok(Math.abs(consonantBox.y + consonantBox.height / 2 - playBox.y - playBox.height / 2) < 2);
    assert.deepEqual(await consonantSelect.locator("option").evaluateAll(options => options.map(option => option.value)), ["m", "n"]);
    const player = page.locator("#physicalPreviewAudio");
    for (const vowel of ["a", "i", "u", "e", "o"]) {
      await chooseVowel(vowel);
      for (const consonant of ["m", "n"]) {
        await consonantSelect.selectOption(consonant);
        const token = consonant + vowel;
        assert.ok((await page.locator("#nasalCalibrationStatus").innerText()).startsWith(`/${token}/`));
        if (process.argv.includes("--synthesize")) {
          const previousSrc = await player.getAttribute("src");
          await page.locator("#playSampleButton").click();
          await page.waitForFunction(({ token, previousSrc }) => {
            const audio = document.getElementById("physicalPreviewAudio");
            return audio.currentSrc !== previousSrc && audio.played.length > 0 &&
              state.nasalPreviewDiagnostics[token]?.stages && !document.getElementById("playSampleButton").disabled;
          }, { token, previousSrc }, { timeout: 60000 });
        }
      }
    }

    const nasalCanvas = page.locator("#nasalProfileCanvas");
    await chooseVowel("a");
    for (const [consonant, endpoint, dx] of [["m", "start", -0.05], ["n", "end", 0.05]]) {
      await consonantSelect.selectOption(consonant);
      await nasalCanvas.scrollIntoViewIfNeeded();
      const from = await nasalCanvas.evaluate((canvas, endpoint) => {
        const { handles, handleY, plot } = state.nasalProfilePlot;
        const { width, height } = plotSize(canvas);
        const rect = canvas.getBoundingClientRect();
        const handle = handles.find(item => item.endpoint === endpoint);
        return {
          x: rect.left + handle.x / width * rect.width, y: rect.top + handleY / height * rect.height,
          span: (plot.right - plot.left) / width * rect.width,
          interval: nasalClosureInterval(normalizedNasalTuning(nasalClassFromToken(selectedNasalToken()))),
        };
      }, endpoint);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + dx * from.span, from.y, { steps: 4 });
      await page.mouse.up();
      const after = await page.evaluate(() => nasalClosureInterval(normalizedNasalTuning(nasalClassFromToken(selectedNasalToken()))));
      const fixed = endpoint === "start" ? "end" : "start";
      assert.ok(Math.abs(after[endpoint] - from.interval[endpoint] - dx) < 0.003, consonant + " dragged boundary");
      assert.ok(Math.abs(after[fixed] - from.interval[fixed]) < 0.0002, consonant + " opposite boundary stays in place");
      assert.ok(Math.abs(Number(await page.locator("#nasalClosureStartInput").inputValue()) - after.start) < 0.0002);
      assert.ok(Math.abs(Number(await page.locator("#nasalClosureEndInput").inputValue()) - after.end) < 0.0002);
    }
    const startInput = page.locator("#nasalClosureStartInput");
    const endInput = page.locator("#nasalClosureEndInput");
    const areaInput = page.locator("#nasalClosureAreaInput");
    await startInput.press("Home");
    await endInput.press("End");
    assert.equal(Number(await startInput.inputValue()), 0.34);
    assert.equal(Number(await endInput.inputValue()), 1);
    await page.locator("#resetNasalTuningBtn").click();
    const contactPosition = Number(await endInput.inputValue());
    await startInput.press("End");
    await areaInput.press("Home");
    assert.equal(Number(await startInput.inputValue()), contactPosition);
    assert.equal(Number(await areaInput.inputValue()), 0);
    await nasalCanvas.scrollIntoViewIfNeeded();
    const grip = await nasalCanvas.evaluate(canvas => {
      const { handles, handleY, plot } = state.nasalProfilePlot;
      const rect = canvas.getBoundingClientRect(), size = plotSize(canvas);
      return { x: rect.left + (handles[1].x + 4) * rect.width / size.width,
        y: rect.top + handleY * rect.height / size.height, span: (plot.right - plot.left) * rect.width / size.width };
    });
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.span * 0.05, grip.y);
    await page.mouse.up();
    assert.equal(Number(await startInput.inputValue()), contactPosition, "The opposite grip stays put at a point contact");
    assert.ok(Number(await endInput.inputValue()) > contactPosition + 0.04, "The outward-facing grip reopens the interval");

    // Short injected samples test UI routing without extra physical synthesis.
    const routing = await page.evaluate(async () => {
      const vowelRenderer = synthesizeVowel, nasalRenderer = synthesizeSyllable;
      const calls = [];
      try {
        synthesizeVowel = token => { calls.push(`vowel:${token}`); return { samples: new Float32Array(480), sampleRate: currentOutputSampleRate() }; };
        synthesizeSyllable = token => { calls.push(`nasal:${token}`); return { samples: new Float32Array(480), sampleRate: currentOutputSampleRate() }; };
        setActiveTab("consonantTab");
        document.querySelector('[data-physical-vowel="i"]').click();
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
