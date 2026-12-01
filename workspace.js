/* UI-only adapter. Existing controls, profile keys, and DSP stay in app.js. */
(() => {
  "use strict";
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const node = (tag, className, html = "") => {
    const element = document.createElement(tag);
    element.className = className;
    element.innerHTML = html;
    return element;
  };
  const internalKeys = new Set([
    "profile_ans", "profile_pns", "profile_soft_palate_hinge", "profile_velum_tip",
    "profile_posterior_pharyngeal_wall", "profile_hyoid", "profile_larynx",
  ]);
  const sourceIds = [
    "ageInput", "sexInput", "heightInput", "weightInput", "bodyFatInput",
    "primaryLanguageInput", "phoneticTargetProfileInput", "populationInput",
    "referenceImageStyleInput", "dataSourceInput", "profileDirectionInput",
  ];
  const stages = {
    setupTab: ["design", "01", "画像と特徴点"],
    physicalModelTab: ["design", "02", "物理モデル"],
    vowelTab: ["design", "03", "母音確認"],
    consonantTab: ["design", "03", "鼻音確認"],
    seedSearchTab: ["speaker", "04", "Seed探索"],
    speakerTrainingTab: ["speaker", "05", "話者学習"],
    finalPreviewTab: ["speaker", "06", "最終確認"],
    experimentTab: ["experiment", "", "実験・診断"],
    referenceTab: ["reference", "", "資料・方針"],
  };
  const ui = {
    source: null, pending: false, view: "body", section: "vocalTractProfileSliders",
    internalKey: "profile_hyoid", internalDrag: null, internalCursor: null,
    previewKey: null, audioKey: null, previewBlob: null, audioUrl: null,
    generating: false, generationTimer: null, renderQueued: false, appliedDepth: 0,
  };

  const layout = node("div", "studio-layout");
  const tree = node("aside", "studio-tree", `
    <label class="parameter-search">パラメータ検索<input id="parameterSearch" type="search" placeholder="名前・変数名" /></label>
    <div id="parameterResults" hidden></div><nav id="stageTree" aria-label="設計工程"></nav>
    <nav id="sectionTree" aria-label="編集対象"></nav>
    <div class="tree-bottom"><button id="openReferences" type="button">資料・方針</button>
    <button disabled title="記録タイミング未確定">変更履歴</button><button disabled title="スナップショット比較・未実装">比較</button></div>`);
  const center = node("section", "studio-center", `
    <header class="stage-title"><div><span id="stageWorkspaceName">設計</span><h2 id="currentStageTitle">画像と特徴点</h2></div>
    <div class="mobile-pane-switch"><button type="button" data-mobile-pane="tree">工程</button><button type="button" data-mobile-pane="stage">画面</button><button type="button" data-mobile-pane="inspector">設定</button></div></header>
    <div id="estimateStrip" class="estimate-strip" aria-label="推定概要"></div>
    <div id="referencePending" class="reference-pending" hidden role="status"><span>参照に未適用の変更があります</span>
    <button id="applyReferenceBtn" type="button">設計に再適用</button><button id="discardReferenceBtn" type="button">参照変更を取消</button></div>`);
  const inspector = node("aside", "studio-inspector", `
    <header class="inspector-header"><span>INSPECTOR</span><h2 id="inspectorTitle">基本プロファイル</h2>
    <details id="rangeLegend"><summary>範囲の凡例</summary><dl>
    <div><dt>薄い帯</dt><dd>形態的妥当範囲</dd></div><div><dt>濃い帯</dt><dd>編集可能範囲</dd></div>
    <div><dt>丸 / 破線</dt><dd>中心値 / 安静位置</dd></div><div><dt>下段の帯</dt><dd>発話運動範囲</dd></div></dl></details></header>
    <div class="inspector-scroll"></div>`);
  const main = $("main.workspace");
  const oldNav = $(".workflow-nav");
  main.before(layout);
  layout.append(tree, center, inspector);
  center.append($("#floatingPreviewDock"), main);
  main.classList.add("stage-scroll");
  $("#stageTree").append(oldNav);
  $(".workflow-tools", oldNav).remove();
  const inspectorScroll = $(".inspector-scroll");
  const panels = {};
  for (const key of Object.keys(stages)) {
    const panel = node("div", "inspector-page");
    panel.dataset.inspectorFor = key;
    panel.hidden = key !== "setupTab";
    panels[key] = panel;
    inspectorScroll.append(panel);
  }
  const move = (selector, destination) => { const element = $(selector); if (element) destination.append(element); return element; };
  const group = (label, id, destination, open = true) => {
    const detail = node("details", "inspector-group", `<summary>${label}</summary>`);
    detail.id = `${id}Group`;
    detail.open = open;
    move(`#${id}`, detail);
    destination.append(detail);
    return detail;
  };
  move("#setupTab .input-pane", panels.setupTab);
  $(".stage-heading", panels.setupTab)?.remove();
  $(".stage-description", panels.setupTab)?.remove();
  const direction = $("#profileDirectionInput").closest("label");
  $(".form-grid", panels.setupTab).append(direction);
  for (const id of ["profileShowArticulationLandmarks", "profileShowVocalTract"]) {
    $(`#${id}`).checked = false;
    $(`#${id}`).closest("label").hidden = true;
  }
  const sourceTabs = node("div", "source-view-tabs", `<button data-source-view="body" type="button">全身正面</button><button data-source-view="face" type="button">頭頚部正面</button><button data-source-view="profile" type="button">頭頚部側面</button>`);
  $("#setupTab .preview-layout").before(sourceTabs);
  const sourceCards = {
    body: $("#bodyImageCanvas").closest(".preview-card"),
    face: $("#faceImageCanvas").closest(".preview-card"),
    profile: $("#profileImageCanvas").closest(".preview-card"),
  };
  $("#landmarkHintPanel").classList.add("inline-landmark-hint");

  // Move existing DOM nodes, never clone inputs or their handlers.
  const physical = panels.physicalModelTab;
  const referenceControls = node("section", "inspector-section", `<h3>参照画像</h3>
    <label class="inline-check"><input id="showDesignReference" type="checkbox" checked />背景に表示</label>
    <label>不透明度<input id="designReferenceOpacity" type="range" min="0" max="0.6" step="0.01" value="0.18" /></label>
    <output id="designScaleStatus"></output>`);
  physical.append(referenceControls);
  move(".physical-layer-toolbar", referenceControls);
  const internal = node("section", "inspector-section", `<h3>内部構造の設計点</h3><label>設計点<select id="internalPointSelect"></select></label>
    <div class="internal-coordinate-grid"><label>X / cm<input id="internalPointX" type="number" step="0.01" /></label><label>Y / cm<input id="internalPointY" type="number" step="0.01" /></label></div>
    <small>側面画面の原点基準</small>`);
  physical.append(internal);
  for (const key of internalKeys) {
    const option = document.createElement("option");
    option.value = key; option.textContent = labels[key] || key;
    $("#internalPointSelect").append(option);
  }
  $("#internalPointSelect").value = ui.internalKey;
  const recalc = move(".detail-recalculation-controls", physical);
  recalc.classList.add("inspector-section");
  const parameterGroups = [
    ["声道プロファイル", "vocalTractProfileSliders"],
    ["声門", "glottalPhysiologySliders"],
    ["体幹・呼吸", "trunkPhysiologySliders"],
    ["声門の運動範囲", "glottalPerformanceRanges"],
    ["声道の運動範囲", "vocalTractPerformanceRanges"],
    ["体幹の運動範囲", "trunkPerformanceRanges"],
    ["音響損失・結合", "advancedAcousticSliders"],
  ];
  for (const [label, id] of parameterGroups) group(label, id, physical, id === ui.section);
  const placeholders = node("details", "inspector-group placeholder-group", `<summary>拡張予定の項目</summary>`);
  for (const key of ["f0_reference_hz", "larynx_height_offset_mm", "sinus_neck_area_cm2", "sinus_neck_length_cm"]) {
    const field = node("label", "placeholder-field");
    field.textContent = key;
    const input = document.createElement("input"); input.disabled = true; input.placeholder = "編集UI未接続";
    field.append(input); placeholders.append(field);
  }
  physical.append(placeholders);
  group("母音の発話運動", "vowelExecutionSliders", panels.vowelTab);
  group("子音の発話運動", "consonantExecutionSliders", panels.consonantTab);
  move(".nasal-control-grid", panels.consonantTab);
  const estimates = $("#physicalAdvancedSettingsMount .analysis-pane");
  const estimatesDetail = node("details", "estimation-detail", "<summary>推定値・観測点の相互参照</summary>");
  estimatesDetail.append(estimates);
  $("#physicalModelTab").append(estimatesDetail);
  const exports = node("details", "physical-export", "<summary>物理プレビューの書き出し</summary>");
  move(".preview-export-actions", exports);
  move("#constraintOutput", exports);
  $("#vowelTab").append(exports);
  $("#physicalAdvancedSettings").remove();
  move(".physical-articulation-pane", panels.vowelTab);
  const vowelChips = $(".physical-vowel-selector");
  $("#floatingPreviewDock .floating-phoneme-select").after(vowelChips);
  move(".physical-model-runtime-controls", $("#floatingPreviewDock"));

  // Retain working runtime panels beside the explicitly unconnected public pipeline.
  move(".tts-backend-panel", panels.seedSearchTab);
  group("中間音声プロファイル", "voiceControlSliders", panels.seedSearchTab, false);
  move(".identity-summary-strip", panels.seedSearchTab);
  move("#resetVoiceControlOverridesBtn", panels.seedSearchTab);
  move(".speaker-inversion-panel", $("#speakerTrainingTab"));
  move(".speaker-inversion-training-controls", panels.speakerTrainingTab);
  move(".speaker-inversion-advanced", panels.speakerTrainingTab);
  const candidateTransfer = $("#speakerTrainingTab .public-flow-main");
  const candidateInfo = node("details", "candidate-transfer", "<summary>Seed探索からの受け渡し（未接続）</summary>");
  move("#publicTrainingSamples", candidateInfo);
  move("#publicTrainingReadiness", candidateInfo);
  candidateTransfer.replaceChildren(candidateInfo);
  $("#publicSeedRun").disabled = true;
  $("#publicSeedStatus").textContent = "候補生成・学習への自動受け渡しは未接続です。";
  move(".identity-compiler-panel", $("#speakerTrainingTab"));
  const finalStub = $("#finalPreviewTab .final-preview-layout > .workflow-form-section:not(.registration-section)");
  finalStub.remove();
  move(".tts-demo-panel", $("#finalPreviewTab .final-preview-layout"));
  move(".registration-section", panels.finalPreviewTab);
  $(".registration-section .note").textContent = "話者登録APIは未接続です。現在の生成条件はヘッダーから保存できます。";
  panels.finalPreviewTab.append(node("section", "inspector-section api-placeholder", `<h3>生成API</h3>
    <label class="inline-check"><input type="checkbox" disabled />有効化</label>
    <label>エンドポイント<input value="/api/v1/speech" readonly /></label><span class="implementation-badge">未実装</span>`));
  move(".output-dataset-panel", $("#experimentTab"));
  move("#physicalDiagnostics", $("#experimentTab"));
  $("#ttsModelTab").hidden = true; $("#outputTab").hidden = true;
  for (const el of $$(".workflow-stage-banner, .stage-footer-actions, .physical-computation-flow")) el.hidden = true;
  for (const el of $$("#vowelTab > .pane:not(.vowel-calibration-pane)")) el.hidden = true;
  // Preserve context for backend operations without pretending a runtime is installed.
  panels.speakerTrainingTab.append(node("section", "inspector-section", "<h3>Speaker Inversion</h3><p>学習環境の状態と実行ログはステージに表示されます。</p>"));
  panels.experimentTab.append(node("section", "inspector-section", "<h3>実験・診断</h3><p>実行条件と生成物は各実験に記録されます。</p>"));
  panels.referenceTab.append(node("section", "inspector-section", "<h3>資料・方針</h3><p>出典ごとの利用範囲と、公開版の採用基準。</p>"));

  function sourceSignature() {
    const external = Object.fromEntries(Object.entries(state.landmarks.profile).filter(([key]) => !internalKeys.has(key)));
    return JSON.stringify([sourceIds.map(id => $(`#${id}`).value), state.landmarks.body, state.landmarks.face, external]);
  }
  function captureSource() {
    ui.source = {
      values: Object.fromEntries(sourceIds.map(id => [id, $(`#${id}`).value])),
      landmarks: structuredClone(state.landmarks), images: { ...state.images },
      imageFiles: { ...state.imageFiles }, imageNames: { ...state.imageNames }, signature: sourceSignature(),
    };
    ui.pending = false;
  }
  function referenceChanged() {
    ui.pending = Boolean(ui.source && (sourceSignature() !== ui.source.signature ||
      Object.keys(state.images).some(key => state.images[key] !== ui.source.images[key])));
    renderCompositionGuide();
    draw();
  }
  function withAppliedInputs(callback) {
    if (!ui.pending || !ui.source || ui.appliedDepth) return callback();
    const current = Object.fromEntries(sourceIds.map(id => [id, $(`#${id}`).value]));
    const currentLandmarks = state.landmarks;
    const currentImages = state.images;
    const currentNames = state.imageNames;
    ui.appliedDepth++;
    try {
      for (const id of sourceIds) $(`#${id}`).value = ui.source.values[id];
      state.landmarks = { ...ui.source.landmarks, profile: designPoints() };
      state.images = ui.source.images;
      state.imageNames = ui.source.imageNames;
      return callback();
    } finally {
      for (const id of sourceIds) $(`#${id}`).value = current[id];
      state.landmarks = currentLandmarks; state.images = currentImages; state.imageNames = currentNames;
      ui.appliedDepth--;
    }
  }
  function designPoints() {
    const observed = ui.source?.landmarks.profile ?? state.landmarks.profile;
    return { ...observed, ...Object.fromEntries([...internalKeys].map(key => [key, state.landmarks.profile[key]])) };
  }
  function discardReference() {
    if (!ui.source) return;
    for (const id of sourceIds) $(`#${id}`).value = ui.source.values[id];
    const points = designPoints();
    state.landmarks = structuredClone(ui.source.landmarks);
    for (const key of internalKeys) state.landmarks.profile[key] = points[key];
    state.images = { ...ui.source.images }; state.imageFiles = { ...ui.source.imageFiles }; state.imageNames = { ...ui.source.imageNames };
    ui.pending = false;
    for (const mode of ["body", "face", "profile"]) $(`#${mode}ImageInput`).value = "";
    renderCompositionGuide(); draw();
  }
  function drawReferenceUnderlay(ctx, width, height) {
    if (!$("#showDesignReference").checked) return;
    const image = ui.source?.images.profile;
    if (!image) return;
    const scale = Math.min(width / image.width, height / image.height);
    ctx.save();
    ctx.globalAlpha = Number($("#designReferenceOpacity").value);
    ctx.drawImage(image, (width - image.width * scale) / 2, (height - image.height * scale) / 2, image.width * scale, image.height * scale);
    ctx.restore();
  }
  function drawInternalPoints(ctx) {
    if (els.physicalShowArticulation.checked === false) return;
    ctx.save();
    for (const key of internalKeys) {
      const point = state.landmarks.profile[key];
      if (!finitePoint(point)) continue;
      ctx.globalAlpha = ui.internalDrag && key !== ui.internalKey ? 0.22 : 1;
      ctx.beginPath(); ctx.arc(point.x, point.y, key === ui.internalKey ? 7 : 4, 0, Math.PI * 2);
      ctx.strokeStyle = "#8e79cf"; ctx.lineWidth = 1.5;
      if (!ui.internalDrag || key !== ui.internalKey) { ctx.fillStyle = "#eeeaf9"; ctx.fill(); }
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawInternalCursor(ctx) {
    if (!ui.internalCursor || !els.physicalShowArticulation.checked) return;
    const { x, y } = ui.internalCursor;
    ctx.save();
    ctx.strokeStyle = "rgba(152,192,226,0.42)"; ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(0, y); ctx.lineTo(ctx.canvas.width, y);
    ctx.moveTo(x, 0); ctx.lineTo(x, ctx.canvas.height); ctx.stroke();
    ctx.strokeStyle = "#c8ddf1"; ctx.lineWidth = 1;
    for (const radius of [8, 14]) {
      ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath();
    for (const sign of [-1, 1]) {
      ctx.moveTo(x + sign * 17, y); ctx.lineTo(x + sign * 24, y);
      ctx.moveTo(x, y + sign * 17); ctx.lineTo(x, y + sign * 24);
    }
    ctx.stroke(); ctx.fillStyle = "#c8ddf1";
    ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill();
    if (ui.internalDrag) {
      ctx.font = "15px Segoe UI"; ctx.textAlign = "right";
      ctx.fillText(labels[ui.internalDrag] || ui.internalDrag, ctx.canvas.width - 16, 28);
    }
    ctx.restore();
  }
  function modelPoint(event) {
    const canvas = els.physicalSagittalCanvas;
    const point = canvasPoint(event, canvas);
    const scale = Math.min((canvas.width - 36) / 720, (canvas.height - 34) / 560);
    return { x: (point.x - (canvas.width - 720 * scale) / 2) / scale, y: (point.y - (canvas.height - 560 * scale) / 2) / scale };
  }
  function updateInternal(key, point) {
    if (!internalKeys.has(key)) return;
    state.landmarks.profile[key] = { x: clamp(point.x, 0, 720), y: clamp(point.y, 0, 560) };
    state.vocalTractGeometry = withAppliedInputs(buildVocalTractGeometry);
    state.physicalTransferCache = null; state.physicalBandwidthAudition = null; state.lastWav = null;
    withAppliedInputs(renderConstraints); draw();
  }

  function canonicalTab(id) { return ({ ttsModelTab: "seedSearchTab", outputTab: "finalPreviewTab", detailTab: "physicalModelTab" })[id] ?? id; }
  function navigate(id) {
    const stage = stages[id] ?? stages.setupTab;
    document.body.dataset.workspace = stage[0];
    document.body.dataset.stage = id;
    document.body.dataset.mobilePane = "stage";
    $("#currentStageTitle").textContent = `${stage[1] ? `${stage[1]}  ` : ""}${stage[2]}`;
    $("#stageWorkspaceName").textContent = ({ design: "設計", speaker: "話者化", experiment: "実験・診断", reference: "資料" })[stage[0]];
    $("#inspectorTitle").textContent = id === "setupTab" ? "基本プロファイル" : stage[2];
    for (const button of $$("[data-workspace]")) {
      const active = button.dataset.workspace === stage[0];
      button.classList.toggle("active", active); button.setAttribute("aria-pressed", String(active));
    }
    for (const button of $$(".workflow-step")) button.hidden = stages[button.dataset.tabTarget][0] !== stage[0];
    for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== id;
    $("#rangeLegend").hidden = !["physicalModelTab", "vowelTab", "consonantTab"].includes(id);
    $("#floatingPreviewDock").hidden = !["physicalModelTab", "vowelTab", "consonantTab"].includes(id);
    if ($("#floatingPreviewDock").hidden) clearTimeout(ui.generationTimer);
    $(".physical-vowel-selector").hidden = id === "consonantTab";
    $("#auditionHeading").textContent = id === "consonantTab" ? "鼻音ターゲット＋単音プレビュー" : "母音ターゲット＋単音プレビュー";
    $("#playSampleButton").textContent = "再生";
    renderTree(id);
    main.scrollTop = 0; inspectorScroll.scrollTop = 0;
  }
  function treeAction(label, callback, active = false) {
    const button = node("button", `tree-action${active ? " active" : ""}`);
    button.type = "button"; button.textContent = label;
    button.addEventListener("click", callback); $("#sectionTree").append(button);
  }
  function focusGroup(id) {
    const element = $(`#${id}Group`) ?? $(`#${id}`);
    if (!element) return;
    if (element.tagName === "DETAILS") element.open = true;
    ui.section = id;
    document.body.dataset.mobilePane = "inspector";
    element.scrollIntoView({ block: "start" });
  }
  function renderTree(id) {
    $("#sectionTree").replaceChildren();
    if (id === "setupTab") {
      for (const [key, label] of [["body", "全身正面"], ["face", "頭頚部正面"], ["profile", "頭頚部側面"]]) treeAction(label, () => selectSourceView(key), ui.view === key);
    } else if (id === "physicalModelTab") {
      treeAction("構音空間", () => $(".physical-model-shape-pane").scrollIntoView({ block: "start" }));
      treeAction("伝達特性・音響", () => $(".physical-transfer-pane").scrollIntoView({ block: "start" }));
      for (const [label, key] of parameterGroups) treeAction(label, () => focusGroup(key));
    } else if (["vowelTab", "consonantTab"].includes(id)) {
      treeAction("母音の調整", () => setActiveTab("vowelTab"), id === "vowelTab");
      treeAction("鼻音の調整", () => setActiveTab("consonantTab"), id === "consonantTab");
    } else if (id === "experimentTab") {
      for (const button of $$("#experimentToolTabs button")) treeAction(button.textContent.trim(), () => { button.click(); main.scrollTop = 0; });
    }
  }
  function selectSourceView(mode) {
    ui.view = mode;
    for (const [key, card] of Object.entries(sourceCards)) card.hidden = key !== mode;
    for (const button of $$("[data-source-view]")) {
      button.classList.toggle("active", button.dataset.sourceView === mode);
      button.setAttribute("aria-pressed", String(button.dataset.sourceView === mode));
    }
    $(".body-preview-row").hidden = mode !== "body";
    $(".head-preview-grid").hidden = mode === "body";
    renderTree("setupTab"); draw();
  }

  function previewSignature() {
    return JSON.stringify([state.activeTab === "consonantTab" ? selectedNasalToken() : selectedVowel(), state.constraints,
      state.vowelAreaTuning, state.vowelWidthTuning, state.nasalTuning, state.vocalTractGeometry,
      currentOutputSampleRate(), state.physicalAuditionStages]);
  }
  async function generatePreview(play = false) {
    if (ui.generating) return;
    clearTimeout(ui.generationTimer);
    const key = previewSignature();
    if (ui.audioKey === key && ui.previewBlob) {
      if (play) {
        try { await $("#physicalPreviewAudio").play(); }
        catch (error) { $("#auditionStatus").textContent = `再生失敗: ${error.message}`; }
      }
      return;
    }
    ui.generating = true; $("#auditionStatus").textContent = "生成中";
    $("#playSampleButton").disabled = true; $("#regeneratePreviewBtn").disabled = true;
    try {
      // Yield before synchronous CPU synthesis so the busy state can paint.
      await new Promise(resolve => setTimeout(resolve, 30));
      if (key !== previewSignature() || $("#floatingPreviewDock").hidden) {
        $("#auditionStatus").textContent = "変更あり";
        return;
      }
      const audio = withAppliedInputs(() => state.activeTab === "consonantTab"
        ? synthesizeSyllable(selectedNasalToken())
        : synthesizeVowel(selectedVowel(), { captureStageSpectra: true, auditionStages: physicalAuditionStagesFromUi() }));
      const blob = encodeWav(audio.samples, audio.sampleRate);
      if (ui.audioUrl) URL.revokeObjectURL(ui.audioUrl);
      ui.audioUrl = URL.createObjectURL(blob); ui.previewBlob = blob; ui.audioKey = key; state.lastWav = blob;
      const player = $("#physicalPreviewAudio"); player.src = ui.audioUrl; player.hidden = false;
      if (audio.stage_spectra) {
        state.lastPhysicalSynthesisDiagnostic = { vowel: selectedVowel(), analysis_revision: state.analysisRevision,
          audition_stages: audio.audition_stages, rendered_spectrum_diagnostic: audio.rendered_spectrum_diagnostic, stage_spectra: audio.stage_spectra };
      }
      if (state.activeTab === "consonantTab") {
        state.nasalPreviewDiagnostics[selectedNasalToken()] = {
          manual_tuning: true, level: audio.nasal_model?.level_matching ?? null,
          continuity: audio.nasal_model?.voicing_continuity_diagnostic ?? null,
          stages: audio.nasal_model?.stage_diagnostic ?? null, source: audio.nasal_model?.glottal_source_model ?? null,
        };
        renderNasalCalibration();
      }
      $("#auditionStatus").textContent = key === previewSignature() ? "生成済み" : "変更あり";
      if (play && key === previewSignature()) await player.play();
      draw();
    } catch (error) {
      $("#auditionStatus").textContent = `生成・再生失敗: ${error.message}`;
    } finally {
      ui.generating = false;
      $("#playSampleButton").disabled = false; $("#regeneratePreviewBtn").disabled = false;
    }
  }
  function decorateRange(row, input, item, bounds) {
    let bands = $(".design-range-bands", row);
    if (!bands) {
      bands = node("div", "design-range-bands", '<span class="plausibility-band"></span><span class="edit-band"></span><span class="rest-marker"></span><span class="center-marker"></span><span class="performance-band"></span>');
      $(".slider-cell", row)?.prepend(bands);
    }
    const ranges = [item.morphological_plausibility_range, bounds, item.performance_control_range].filter(Boolean);
    const lo = Math.min(bounds.min, ...ranges.map(range => Number(range.min)).filter(Number.isFinite));
    const hi = Math.max(bounds.max, ...ranges.map(range => Number(range.max)).filter(Number.isFinite));
    const percent = value => Math.max(0, Math.min(100, (Number(value) - lo) / Math.max(0.0001, hi - lo) * 100));
    const band = (selector, range) => {
      const element = $(selector, bands);
      element.hidden = !range || !Number.isFinite(Number(range.min)) || !Number.isFinite(Number(range.max));
      if (element.hidden) return;
      element.style.left = `${percent(range.min)}%`; element.style.width = `${percent(range.max) - percent(range.min)}%`;
      element.title = `${range.min} – ${range.max}`;
    };
    band(".plausibility-band", item.morphological_plausibility_range);
    band(".edit-band", bounds); band(".performance-band", item.performance_control_range);
    $(".center-marker", bands).style.left = `${percent(item.center)}%`;
    $(".rest-marker", bands).hidden = !Number.isFinite(item.resting_anatomical_state?.value);
    $(".rest-marker", bands).style.left = `${percent(item.resting_anatomical_state?.value)}%`;
    input.style.marginLeft = `${percent(bounds.min)}%`;
    input.style.width = `${percent(bounds.max) - percent(bounds.min)}%`;
    // The native range remains the keyboard/pointer input; all semantic bands are read-only.
  }
  function render() {
    if (ui.renderQueued) return;
    ui.renderQueued = true;
    requestAnimationFrame(() => {
      ui.renderQueued = false;
      $("#referencePending").hidden = !ui.pending;
      for (const id of ["saveProjectBtn", "saveJsonBtn", "exportVoiceControlProfileBtn"]) {
        $(`#${id}`).disabled = ui.pending;
        $(`#${id}`).title = ui.pending ? "参照変更を再適用または取消してから保存" : "";
      }
      const calibration = state.calibration;
      els.physicalSagittalCanvas.style.cursor = els.physicalShowArticulation.checked ? "none" : "crosshair";
      const cm = calibration?.views?.head_profile?.cm_per_px;
      $("#designScaleStatus").textContent = cm ? `1 px = ${cm.toFixed(4)} cm / 適用済み` : "スケール未確定";
      $("#estimateStrip").replaceChildren();
      const metrics = [["声道長", `${format(state.constraints.vocal_tract_length_cm?.center, 1)} cm`],
        ["基準F0", `${format(state.constraints.f0_mean_hz?.center, 0)} Hz`],
        ["較正", cm ? `${cm.toFixed(3)} cm/px` : "未確定"], ["参照", ui.pending ? "変更未適用" : "適用済み"]];
      for (const [label, value] of metrics) {
        const item = node("div", "estimate-metric");
        const name = node("span", ""); name.textContent = label;
        const result = node("strong", ""); result.textContent = value; item.append(name, result); $("#estimateStrip").append(item);
      }
      const point = state.landmarks.profile[ui.internalKey];
      for (const [axis, id] of [["x", "internalPointX"], ["y", "internalPointY"]]) {
        const input = $(`#${id}`); input.disabled = !cm;
        if (document.activeElement !== input) input.value = cm && point ? (point[axis] * cm).toFixed(2) : "";
      }
      for (const row of $$("[data-constraint-key]")) {
        const item = state.constraints[row.dataset.constraintKey]; const input = $("input[type=range]", row);
        if (item && input) decorateRange(row, input, item, { min: Number(input.min), max: Number(input.max) });
      }
      const signature = previewSignature();
      if (signature !== ui.previewKey) {
        ui.previewKey = signature;
        if (!ui.generating) $("#auditionStatus").textContent = ui.audioKey ? "変更あり" : "未生成";
        clearTimeout(ui.generationTimer);
        if ($("#autoRegeneratePreview").checked && !$("#floatingPreviewDock").hidden) ui.generationTimer = setTimeout(() => generatePreview(false), 800);
      }
    });
  }

  window.CVD_WORKSPACE = {
    captureSource, resetSource: () => { ui.source = null; ui.pending = false; },
    referenceChanged, withAppliedInputs, designPoints,
    designDirection: () => ui.source?.values.profileDirectionInput,
    drawReferenceUnderlay, drawInternalPoints, drawInternalCursor, isInternalPoint: key => internalKeys.has(key),
    canonicalTab, navigate, render, decorateRange, play: () => generatePreview(true),
    hasPendingReference: () => ui.pending,
  };
  captureSource();
  $("#applyReferenceBtn").addEventListener("click", runBasicAnalysis);
  $("#applyReferenceBtn").title = "参照を適用し、手動調整した中心値も推定値に戻します";
  $("#discardReferenceBtn").addEventListener("click", discardReference);
  $("#regeneratePreviewBtn").addEventListener("click", () => { ui.audioKey = null; generatePreview(false); });
  $("#autoRegeneratePreview").addEventListener("change", () => {
    clearTimeout(ui.generationTimer);
    if ($("#autoRegeneratePreview").checked) generatePreview(false);
  });
  $("#showDesignReference").addEventListener("change", draw);
  $("#designReferenceOpacity").addEventListener("input", draw);
  $("#internalPointSelect").addEventListener("change", event => { ui.internalKey = event.target.value; draw(); });
  for (const [axis, id] of [["x", "internalPointX"], ["y", "internalPointY"]]) {
    $(`#${id}`).addEventListener("change", event => {
      const cm = state.calibration?.views?.head_profile?.cm_per_px;
      if (!cm || !event.target.value.trim() || !Number.isFinite(Number(event.target.value))) return;
      updateInternal(ui.internalKey, { ...state.landmarks.profile[ui.internalKey], [axis]: Number(event.target.value) / cm });
    });
  }
  els.physicalSagittalCanvas.addEventListener("pointerdown", event => {
    if (!els.physicalShowArticulation.checked) return;
    ui.internalCursor = canvasPoint(event, els.physicalSagittalCanvas);
    const point = modelPoint(event);
    const key = [...internalKeys].find(key => finitePoint(state.landmarks.profile[key]) && dist(point, state.landmarks.profile[key]) < 14);
    if (!key) return;
    document.activeElement?.blur?.();
    ui.internalKey = key; ui.internalDrag = key; $("#internalPointSelect").value = key;
    els.physicalSagittalCanvas.setPointerCapture(event.pointerId); updateInternal(key, point); event.preventDefault();
  });
  els.physicalSagittalCanvas.addEventListener("pointermove", event => {
    ui.internalCursor = canvasPoint(event, els.physicalSagittalCanvas);
    if (ui.internalDrag) updateInternal(ui.internalDrag, modelPoint(event));
    else draw();
  });
  els.physicalSagittalCanvas.addEventListener("pointerleave", () => {
    if (!ui.internalDrag) { ui.internalCursor = null; draw(); }
  });
  for (const type of ["pointerup", "pointercancel"]) els.physicalSagittalCanvas.addEventListener(type, event => {
    if (ui.internalDrag) { ui.internalDrag = null; els.physicalSagittalCanvas.releasePointerCapture(event.pointerId); draw(); }
  });
  for (const button of $$("[data-workspace]")) button.addEventListener("click", () => setActiveTab(({ design: "setupTab", speaker: "seedSearchTab", experiment: "experimentTab" })[button.dataset.workspace]));
  for (const button of $$("[data-source-view]")) button.addEventListener("click", () => selectSourceView(button.dataset.sourceView));
  for (const button of $$("[data-mobile-pane]")) button.addEventListener("click", () => { document.body.dataset.mobilePane = button.dataset.mobilePane; });
  $("#openReferences").addEventListener("click", () => setActiveTab("referenceTab"));
  $("#parameterSearch").addEventListener("input", event => {
    const query = event.target.value.trim().toLowerCase(); const results = $("#parameterResults");
    results.replaceChildren(); results.hidden = !query;
    if (!query) return;
    for (const row of $$("[data-constraint-key]")) {
      const key = row.dataset.constraintKey; const label = $(".slider-caption label", row)?.textContent ?? key;
      if (!`${key} ${label}`.toLowerCase().includes(query)) continue;
      const button = node("button", "tree-action"); button.type = "button"; button.textContent = label;
      button.addEventListener("click", () => {
        const panel = row.closest("[data-inspector-for]"); setActiveTab(panel.dataset.inspectorFor);
        const detail = row.closest("details"); if (detail) detail.open = true;
        document.body.dataset.mobilePane = "inspector"; row.scrollIntoView({ block: "center" }); $("input", row)?.focus();
      }); results.append(button);
    }
    if (!results.childElementCount) results.textContent = "該当項目なし";
  });
  document.addEventListener("input", event => {
    if (event.target.closest(".inspector-page, #vowelTab, #consonantTab, #floatingPreviewDock")) render();
  });
  window.addEventListener("beforeunload", () => { clearTimeout(ui.generationTimer); if (ui.audioUrl) URL.revokeObjectURL(ui.audioUrl); });
  for (const button of $$(".header-actions button")) button.title ||= button.textContent.trim();
  selectSourceView("body"); navigate(state.activeTab); render();
})();
