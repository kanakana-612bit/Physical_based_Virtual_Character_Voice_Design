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
    consonantTab: ["design", "03", "子音の調整"],
    nonverbalTab: ["design", "03", "非言語的発声（仮）"],
    seedSearchTab: ["speaker", "04", "Seed探索"],
    speakerTrainingTab: ["speaker", "05", "話者学習"],
    finalPreviewTab: ["speaker", "06", "最終確認"],
    experimentTab: ["experiment", "", "実験・診断"],
    referenceTab: ["reference", "", "資料・方針"],
  };
  const ui = {
    source: null, pending: false, section: "vocalTractProfileSliders",
    internalKey: "profile_hyoid", internalDrag: null, internalCursor: null,
    previewKey: null, audioKey: null, previewBlob: null, audioUrl: null,
    generating: false, generationTimer: null, previewRequest: 0, liveSession: null,
    renderQueued: false, appliedDepth: 0,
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
  const workflowTitles = new Map();
  for (const button of $$(".workflow-step", oldNav)) {
    const number = stages[button.dataset.tabTarget][1];
    const parts = Array.from(button.childNodes, part => part.textContent.trim());
    workflowTitles.set(number, parts.filter(Boolean).join(" "));
  }
  main.before(layout);
  layout.append(tree, center, inspector);
  const speakerPanel = $(".speaker-profile");
  tree.prepend(speakerPanel);
  const speakerButton = $("#speakerProfileButton");
  const speakerDialog = $("#speakerProfileDialog");
  const speakerError = $("#speakerProfileError");
  const portraitImages = $$(".speaker-portrait");
  const avatarFallbacks = $$(".speaker-avatar-fallback");
  let portraitFile = null, portraitUrl = "";

  function syncSpeakerProfile() {
    const face = state.imageFiles.face;
    const hasProfile = state.profileLoaded || Object.values(state.imageFiles).some(Boolean);
    if (face === portraitFile && hasProfile === speakerButton.classList.contains("has-profile")) return hasProfile;
    if (face !== portraitFile) {
      if (portraitUrl) URL.revokeObjectURL(portraitUrl);
      portraitFile = face;
      portraitUrl = face ? URL.createObjectURL(face) : "";
      for (const image of portraitImages) {
        if (portraitUrl) image.src = portraitUrl;
        else image.removeAttribute("src");
        image.hidden = !face;
      }
    }
    for (const fallback of avatarFallbacks) fallback.hidden = !hasProfile || Boolean(face);
    $(".speaker-load-label", speakerButton).hidden = hasProfile;
    speakerButton.classList.toggle("has-profile", hasProfile);
    speakerButton.setAttribute("aria-label", hasProfile ? "話者プロフィールを開く" : "プロフィールを読み込む");
    if (hasProfile) speakerButton.setAttribute("aria-haspopup", "dialog");
    else speakerButton.removeAttribute("aria-haspopup");
    return hasProfile;
  }
  function profileLoadFailed(message) {
    const parent = speakerDialog.open ? $(".speaker-dialog-actions", speakerDialog) : speakerPanel;
    parent.append(speakerError);
    speakerError.textContent = message;
    speakerError.hidden = false;
  }
  function profileOpened() {
    clearTimeout(ui.generationTimer);
    ui.previewRequest++;
    ui.generating = false;
    ui.previewKey = ui.audioKey = ui.previewBlob = null;
    const player = $("#physicalPreviewAudio");
    player.pause();
    player.removeAttribute("src");
    player.load();
    if (ui.audioUrl) URL.revokeObjectURL(ui.audioUrl);
    ui.audioUrl = null;
    syncPreviewControls();
    speakerError.hidden = true;
    syncSpeakerProfile();
    if (speakerDialog.open) speakerDialog.close();
    render();
  }
  speakerButton.addEventListener("click", () => {
    speakerError.hidden = true;
    if (syncSpeakerProfile()) {
      $("#speakerDialogName").textContent = els.projectTitleInput.value.trim() || els.projectTitleInput.defaultValue;
      speakerDialog.showModal();
    } else {
      els.loadProjectInput.click();
    }
  });
  els.loadProjectBtn.addEventListener("click", () => { speakerError.hidden = true; });
  $("#continueProfileBtn").addEventListener("click", () => speakerDialog.close());
  $("#newProfileBtn").addEventListener("click", () => {
    if (window.confirm("現在の編集を終了して、新規プロフィールを作成しますか？ 未保存の変更は失われます。")) {
      window.location.reload();
    }
  });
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
  const sourceCards = {
    body: $("#bodyImageCanvas").closest(".preview-card"),
    face: $("#faceImageCanvas").closest(".preview-card"),
    profile: $("#profileImageCanvas").closest(".preview-card"),
  };
  const sourceZoom = $("#sourceZoom");
  for (const [view, card] of Object.entries(sourceCards)) {
    const title = $("h3", card).textContent;
    const actions = node("div", "source-card-actions");
    const pick = node("button", "source-pick", "画像を選択");
    const zoom = node("button", "source-zoom", "拡大");
    pick.type = zoom.type = "button";
    pick.setAttribute("aria-label", `${title}の画像を選択`);
    zoom.setAttribute("aria-label", `${title}を拡大`);
    zoom.setAttribute("aria-haspopup", "dialog");
    pick.addEventListener("click", () => $(`#${view}ImageInput`).click());
    zoom.addEventListener("click", () => {
      const surface = $(".canvas-stack", card);
      const placeholder = document.createElement("div");
      const { width, height } = surface.getBoundingClientRect();
      placeholder.style.aspectRatio = `${width} / ${height}`;
      placeholder.setAttribute("aria-hidden", "true");
      surface.replaceWith(placeholder);
      $("#sourceZoomTitle").textContent = `${title} — 拡大表示`;
      sourceZoom.append(surface);
      sourceZoom.addEventListener("close", () => {
        placeholder.replaceWith(surface);
        zoom.focus({ preventScroll: true });
      }, { once: true });
      sourceZoom.showModal();
    });
    actions.append(pick, zoom);
    $(".preview-card-head", card).append(actions);
  }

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
    const { width, height } = plotSize(ctx.canvas);
    ctx.save();
    ctx.strokeStyle = "rgba(152,192,226,0.42)"; ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(0, y); ctx.lineTo(width, y);
    ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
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
      ctx.font = plotFont(15); ctx.textAlign = "right";
      drawPlotText(ctx, labels[ui.internalDrag] || ui.internalDrag, width - 16, 28);
    }
    ctx.restore();
  }
  function modelPoint(event) {
    const canvas = els.physicalSagittalCanvas;
    const point = canvasPoint(event, canvas);
    const { width, height } = plotSize(canvas);
    const scale = Math.min((width - 36) / 720, (height - 34) / 560);
    return { x: (point.x - (width - 720 * scale) / 2) / scale, y: (point.y - (height - 560 * scale) / 2) / scale };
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
    $("#currentStageTitle").textContent = workflowTitles.get(stage[1]) ?? stage[2];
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
    $("#liveVowelPreviewBtn").hidden = !supportsLiveVowel(id);
    if (!supportsLiveVowel(id)) stopLivePreview();
    $("#auditionHeading").textContent = id === "consonantTab" ? "子音ターゲット＋単音プレビュー" : "母音ターゲット＋単音プレビュー";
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
      for (const card of Object.values(sourceCards)) {
        treeAction($("h3", card).textContent, () => {
          document.body.dataset.mobilePane = "stage";
          card.scrollIntoView({ block: "start" });
          $(".source-pick", card).focus({ preventScroll: true });
        });
      }
    } else if (id === "physicalModelTab") {
      for (const [label, key] of parameterGroups) treeAction(label, () => focusGroup(key));
    } else if (["vowelTab", "consonantTab", "nonverbalTab"].includes(id)) {
      treeAction("母音の調整", () => setActiveTab("vowelTab"), id === "vowelTab");
      treeAction(stages.consonantTab[2], () => setActiveTab("consonantTab"), id === "consonantTab");
      treeAction(stages.nonverbalTab[2], () => setActiveTab("nonverbalTab"), id === "nonverbalTab");
    } else if (id === "experimentTab") {
      for (const button of $$("#experimentToolTabs button")) treeAction(button.textContent.trim(), () => { button.click(); main.scrollTop = 0; });
    }
  }

  function previewSignature() {
    return JSON.stringify([state.activeTab === "consonantTab" ? selectedNasalToken() : selectedVowel(), state.constraints,
      state.vowelAreaTuning, state.vowelWidthTuning, state.nasalTuning, state.vocalTractGeometry,
      currentOutputSampleRate(), state.physicalAuditionStages]);
  }
  function supportsLiveVowel(id) {
    return id === "physicalModelTab" || id === "vowelTab";
  }
  function scheduleAutoPreview() {
    clearTimeout(ui.generationTimer);
    if (!ui.liveSession && !document.hidden && !$("#floatingPreviewDock").hidden && $("#autoRegeneratePreview").checked) {
      ui.generationTimer = setTimeout(() => generatePreview(false), 800);
    }
  }
  function syncPreviewControls() {
    const live = Boolean(ui.liveSession);
    const button = $("#liveVowelPreviewBtn");
    button.title = live ? "停止" : "連続再生";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-pressed", String(live));
    $("#playSampleButton").disabled = ui.generating;
    $("#regeneratePreviewBtn").disabled = live || ui.generating;
    $("#autoRegeneratePreview").disabled = live;
  }
  function finishLivePreview(session, error) {
    if (ui.liveSession !== session) return;
    ui.liveSession = null;
    syncPreviewControls();
    const ready = ui.audioKey === previewSignature() && ui.previewBlob;
    $("#auditionStatus").textContent = error ? `連続再生失敗: ${error.message ?? error}`
      : ready ? "生成済み" : ui.audioKey ? "変更あり" : "未生成";
    if (!ready && !error) scheduleAutoPreview();
  }
  function stopLivePreview() {
    const session = ui.liveSession;
    if (!session) return;
    stopLiveVowelPlayback();
    finishLivePreview(session);
  }
  async function toggleLivePreview() {
    if (ui.liveSession) {
      stopLivePreview();
      return;
    }
    if (!supportsLiveVowel(state.activeTab) || document.hidden) return;
    clearTimeout(ui.generationTimer);
    ui.previewRequest++;
    ui.generating = false;
    const player = $("#physicalPreviewAudio");
    player.pause();
    if (player.readyState > 0) player.currentTime = 0;
    const session = { signature: previewSignature() };
    ui.liveSession = session;
    syncPreviewControls();
    $("#auditionStatus").textContent = "連続再生を準備中";
    try {
      const params = withAppliedInputs(() => buildLiveVowelParameters());
      await startLiveVowelPlayback(params, error => finishLivePreview(session, error));
      if (ui.liveSession === session) $("#auditionStatus").textContent = "連続再生中";
    } catch (error) {
      finishLivePreview(session, error);
    }
  }
  function updateLivePreview(signature) {
    const session = ui.liveSession;
    if (!session || session.signature === signature) return;
    session.signature = signature;
    try {
      updateLiveVowelPlayback(withAppliedInputs(() => buildLiveVowelParameters()));
    } catch (error) {
      finishLivePreview(session, error);
      stopLiveVowelPlayback();
    }
  }
  async function generatePreview(play = false) {
    if (ui.liveSession) {
      if (!play) return;
      stopLivePreview();
    }
    if (ui.generating) return;
    const request = ++ui.previewRequest;
    clearTimeout(ui.generationTimer);
    const key = previewSignature();
    if (ui.audioKey === key && ui.previewBlob) {
      if (play) {
        try { await $("#physicalPreviewAudio").play(); }
        catch (error) { if (request === ui.previewRequest) $("#auditionStatus").textContent = `再生失敗: ${error.message}`; }
      }
      return;
    }
    ui.generating = true; $("#auditionStatus").textContent = "生成中";
    syncPreviewControls();
    try {
      // Yield before synchronous CPU synthesis so the busy state can paint.
      await new Promise(resolve => setTimeout(resolve, 30));
      if (request !== ui.previewRequest) return;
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
      const player = $("#physicalPreviewAudio"); player.src = ui.audioUrl;
      vowelSignalMonitor?.setPreview(state.activeTab === "consonantTab" ? null : audio, ui.audioUrl, selectedVowel());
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
      if (request === ui.previewRequest) $("#auditionStatus").textContent = `生成・再生失敗: ${error.message}`;
    } finally {
      if (request === ui.previewRequest) {
        ui.generating = false;
        syncPreviewControls();
      }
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
      syncSpeakerProfile();
      const signature = previewSignature();
      updateLivePreview(signature);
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
      if (signature !== ui.previewKey) {
        ui.previewKey = signature;
        if (!ui.generating && !ui.liveSession) $("#auditionStatus").textContent = ui.audioKey ? "変更あり" : "未生成";
        scheduleAutoPreview();
      }
    });
  }

  window.CVD_WORKSPACE = {
    profileOpened, profileLoadFailed,
    captureSource,
    resetSource() {
      const { source, pending } = ui;
      ui.source = null;
      ui.pending = false;
      return () => { ui.source = source; ui.pending = pending; };
    },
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
  $("#liveVowelPreviewBtn").addEventListener("click", toggleLivePreview);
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
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopLivePreview(); });
  window.addEventListener("pagehide", stopLivePreview);
  window.addEventListener("beforeunload", () => { stopLivePreview(); clearTimeout(ui.generationTimer); if (ui.audioUrl) URL.revokeObjectURL(ui.audioUrl); });
  navigate(state.activeTab); render();
})();

/**
 * Three.js r180 · projection math from src/math/Matrix4.js and Vector3.js.
 * Only the methods used by the offline formant view are included.
 *
 * The MIT License
 *
 * Copyright © 2010-2025 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
function formantThreeMath() {
  const WebGLCoordinateSystem = 2000;
  const WebGPUCoordinateSystem = 2001;
  class Matrix4 {
    constructor( n11, n12, n13, n14, n21, n22, n23, n24, n31, n32, n33, n34, n41, n42, n43, n44 ) {
      Matrix4.prototype.isMatrix4 = true;
      this.elements = [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1
      ];
      if ( n11 !== undefined ) {
        this.set( n11, n12, n13, n14, n21, n22, n23, n24, n31, n32, n33, n34, n41, n42, n43, n44 );
      }
    }
    set( n11, n12, n13, n14, n21, n22, n23, n24, n31, n32, n33, n34, n41, n42, n43, n44 ) {
      const te = this.elements;
      te[ 0 ] = n11; te[ 4 ] = n12; te[ 8 ] = n13; te[ 12 ] = n14;
      te[ 1 ] = n21; te[ 5 ] = n22; te[ 9 ] = n23; te[ 13 ] = n24;
      te[ 2 ] = n31; te[ 6 ] = n32; te[ 10 ] = n33; te[ 14 ] = n34;
      te[ 3 ] = n41; te[ 7 ] = n42; te[ 11 ] = n43; te[ 15 ] = n44;
      return this;
    }
    makeRotationX( theta ) {
      const c = Math.cos( theta ), s = Math.sin( theta );
      this.set(
        1, 0, 0, 0,
        0, c, - s, 0,
        0, s, c, 0,
        0, 0, 0, 1
      );
      return this;
    }
    makeRotationY( theta ) {
      const c = Math.cos( theta ), s = Math.sin( theta );
      this.set(
         c, 0, s, 0,
         0, 1, 0, 0,
        - s, 0, c, 0,
         0, 0, 0, 1
      );
      return this;
    }
    multiplyMatrices( a, b ) {
      const ae = a.elements;
      const be = b.elements;
      const te = this.elements;
      const a11 = ae[ 0 ], a12 = ae[ 4 ], a13 = ae[ 8 ], a14 = ae[ 12 ];
      const a21 = ae[ 1 ], a22 = ae[ 5 ], a23 = ae[ 9 ], a24 = ae[ 13 ];
      const a31 = ae[ 2 ], a32 = ae[ 6 ], a33 = ae[ 10 ], a34 = ae[ 14 ];
      const a41 = ae[ 3 ], a42 = ae[ 7 ], a43 = ae[ 11 ], a44 = ae[ 15 ];
      const b11 = be[ 0 ], b12 = be[ 4 ], b13 = be[ 8 ], b14 = be[ 12 ];
      const b21 = be[ 1 ], b22 = be[ 5 ], b23 = be[ 9 ], b24 = be[ 13 ];
      const b31 = be[ 2 ], b32 = be[ 6 ], b33 = be[ 10 ], b34 = be[ 14 ];
      const b41 = be[ 3 ], b42 = be[ 7 ], b43 = be[ 11 ], b44 = be[ 15 ];
      te[ 0 ] = a11 * b11 + a12 * b21 + a13 * b31 + a14 * b41;
      te[ 4 ] = a11 * b12 + a12 * b22 + a13 * b32 + a14 * b42;
      te[ 8 ] = a11 * b13 + a12 * b23 + a13 * b33 + a14 * b43;
      te[ 12 ] = a11 * b14 + a12 * b24 + a13 * b34 + a14 * b44;
      te[ 1 ] = a21 * b11 + a22 * b21 + a23 * b31 + a24 * b41;
      te[ 5 ] = a21 * b12 + a22 * b22 + a23 * b32 + a24 * b42;
      te[ 9 ] = a21 * b13 + a22 * b23 + a23 * b33 + a24 * b43;
      te[ 13 ] = a21 * b14 + a22 * b24 + a23 * b34 + a24 * b44;
      te[ 2 ] = a31 * b11 + a32 * b21 + a33 * b31 + a34 * b41;
      te[ 6 ] = a31 * b12 + a32 * b22 + a33 * b32 + a34 * b42;
      te[ 10 ] = a31 * b13 + a32 * b23 + a33 * b33 + a34 * b43;
      te[ 14 ] = a31 * b14 + a32 * b24 + a33 * b34 + a34 * b44;
      te[ 3 ] = a41 * b11 + a42 * b21 + a43 * b31 + a44 * b41;
      te[ 7 ] = a41 * b12 + a42 * b22 + a43 * b32 + a44 * b42;
      te[ 11 ] = a41 * b13 + a42 * b23 + a43 * b33 + a44 * b43;
      te[ 15 ] = a41 * b14 + a42 * b24 + a43 * b34 + a44 * b44;
      return this;
    }
    makeOrthographic( left, right, top, bottom, near, far, coordinateSystem = WebGLCoordinateSystem, reversedDepth = false ) {
      const te = this.elements;
      const x = 2 / ( right - left );
      const y = 2 / ( top - bottom );
      const a = - ( right + left ) / ( right - left );
      const b = - ( top + bottom ) / ( top - bottom );
      let c, d;
      if ( reversedDepth ) {
        c = 1 / ( far - near );
        d = far / ( far - near );
      } else {
        if ( coordinateSystem === WebGLCoordinateSystem ) {
          c = - 2 / ( far - near );
          d = - ( far + near ) / ( far - near );
        } else if ( coordinateSystem === WebGPUCoordinateSystem ) {
          c = - 1 / ( far - near );
          d = - near / ( far - near );
        } else {
          throw new Error( 'THREE.Matrix4.makeOrthographic(): Invalid coordinate system: ' + coordinateSystem );
        }
      }
      te[ 0 ] = x;    te[ 4 ] = 0;    te[ 8 ] = 0;     te[ 12 ] = a;
      te[ 1 ] = 0;     te[ 5 ] = y;    te[ 9 ] = 0;     te[ 13 ] = b;
      te[ 2 ] = 0;     te[ 6 ] = 0;    te[ 10 ] = c;    te[ 14 ] = d;
      te[ 3 ] = 0;     te[ 7 ] = 0;    te[ 11 ] = 0;    te[ 15 ] = 1;
      return this;
    }
  }
  class Vector3 {
    constructor( x = 0, y = 0, z = 0 ) {
      Vector3.prototype.isVector3 = true;
      this.x = x;
      this.y = y;
      this.z = z;
    }
    applyMatrix4( m ) {
      const x = this.x, y = this.y, z = this.z;
      const e = m.elements;
      const w = 1 / ( e[ 3 ] * x + e[ 7 ] * y + e[ 11 ] * z + e[ 15 ] );
      this.x = ( e[ 0 ] * x + e[ 4 ] * y + e[ 8 ] * z + e[ 12 ] ) * w;
      this.y = ( e[ 1 ] * x + e[ 5 ] * y + e[ 9 ] * z + e[ 13 ] ) * w;
      this.z = ( e[ 2 ] * x + e[ 6 ] * y + e[ 10 ] * z + e[ 14 ] ) * w;
      return this;
    }
    project( camera ) {
      return this.applyMatrix4( camera.matrixWorldInverse ).applyMatrix4( camera.projectionMatrix );
    }
  }
  return { Matrix4, Vector3 };
}

(() => {
  const view = document.getElementById("vowelFormantView");
  const readout = document.getElementById("vowelFormantValues");
  if (!view || !readout) return;
  const { Matrix4, Vector3 } = formantThreeMath();
  const vowels = ["a", "i", "u", "e", "o"];
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "F1・F2・F3の三次元フォルマントプロット");
  view.append(svg);
  view.title = "ドラッグまたは矢印キーで回転、Homeで視点を戻す";

  let yaw = -0.72;
  let pitch = 0.38;
  let pointer = null;
  let frame = 0;
  let previousKey = "";
  let model = null;
  let analyzedTransfer = null;
  let peaks = [];
  const referenceColor = "#a6bef0";
  const estimateColor = "#65d6bd";

  // SVG keeps labels sharp at every device scale. Three.js projects the grid,
  // axis scales, target coordinates and model estimate through the same camera.
  function render() {
    frame = 0;
    const width = view.clientWidth, height = view.clientHeight;
    if (!model || width < 70 || height < 80) return;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const layer = document.createDocumentFragment();
    const add = (tag, attributes, content) => {
      const item = document.createElementNS(namespace, tag);
      for (const [key, value] of Object.entries(attributes)) item.setAttribute(key, value);
      if (content !== undefined) item.textContent = content;
      layer.append(item);
      return item;
    };
    const line = (a, b, stroke, extra = {}) => add("line", {
      x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke, ...extra,
    });
    const text = (x, y, value, fill, size = 12) => add("text", {
      x, y, fill, "font-size": size, "font-family": '"Segoe UI","Yu Gothic UI",sans-serif',
    }, value);
    const camera = {
      matrixWorldInverse: new Matrix4().multiplyMatrices(new Matrix4().makeRotationX(pitch), new Matrix4().makeRotationY(yaw)),
      projectionMatrix: new Matrix4().makeOrthographic(-1, 1, 1, -1, -4, 4),
    };
    const project = ([x, y, z]) => new Vector3(x, y, z).project(camera);
    const corners = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push(project([x, y, z]));
    const halfWidth = Math.max(...corners.map(point => Math.abs(point.x)));
    const halfHeight = Math.max(...corners.map(point => Math.abs(point.y)));
    const scale = Math.min((width / 2 - 41) / halfWidth, (height - 53) / (2 * halfHeight));
    const screen = coordinates => {
      const point = project(coordinates);
      return { x: width / 2 + point.x * scale, y: (height + 17) / 2 - point.y * scale, depth: point.z };
    };
    const edge = (start, end, stroke, extra) => line(screen(start), screen(end), stroke, extra);
    const origin = [-1, -1, -1];
    for (let i = 0; i <= 4; i++) {
      const t = -1 + i / 2;
      edge([-1, -1, t], [1, -1, t], "#36414f");
      edge([t, -1, -1], [t, -1, 1], "#36414f");
      edge([-1, t, -1], [1, t, -1], "#283340");
      edge([-1, t, -1], [-1, t, 1], "#283340");
    }
    // Frequency order is F1 on x, F2 on z (depth), F3 on y (height).
    const axes = [
      { name: "F1", end: [1, -1, -1], color: "#aec5ed" },
      { name: "F2", end: [-1, -1, 1], color: "#e3b989" },
      { name: "F3", end: [-1, 1, -1], color: "#b7aadf" },
    ];
    const previousLabels = [];
    function placeLabel(point, content, color, preferLeft = false) {
      const boxWidth = 7 * content.length + 3, boxHeight = 15;
      const offsets = [7, -boxWidth - 7];
      if (preferLeft) offsets.reverse();
      const options = [];
      for (const dy of [-5, 13, -20, 28, -35, 43]) for (const dx of offsets) {
        const x = Math.max(3, Math.min(width - boxWidth - 3, point.x + dx));
        const y = Math.max(37, Math.min(height - 5, point.y + dy));
        const box = { x, y: y - 12, right: x + boxWidth, bottom: y + boxHeight - 12 };
        const overlap = previousLabels.reduce((area, other) => area +
          Math.max(0, Math.min(box.right, other.right) - Math.max(box.x, other.x)) *
          Math.max(0, Math.min(box.bottom, other.bottom) - Math.max(box.y, other.y)), 0);
        options.push({ x, y, box, overlap });
      }
      const label = options.reduce((best, option) => option.overlap < best.overlap ? option : best);
      previousLabels.push(label.box);
      if (Math.abs(label.y - point.y) > 15) {
        line(point, { x: Math.max(label.x, Math.min(label.box.right, point.x)), y: label.y - 4 }, color, { opacity: 0.62 });
      }
      const node = text(label.x, label.y, content, color);
      node.setAttribute("paint-order", "stroke");
      node.setAttribute("stroke", "#191c22");
      node.setAttribute("stroke-width", "3");
    }
    for (const [index, axis] of axes.entries()) {
      edge(origin, axis.end, axis.color, { "stroke-width": 1.4 });
      for (const mark of [0.25, 0.5, 0.75, 1]) {
        const pos = screen(origin.map((start, dimension) => start + (axis.end[dimension] - start) * mark));
        line({ x: pos.x - 2, y: pos.y + 2 }, { x: pos.x + 2, y: pos.y - 2 }, axis.color);
      }
      const tip = screen(axis.end);
      placeLabel(tip, `${axis.name} ${model.limits[index] / 1000}k`, axis.color, tip.x < width / 2);
    }
    const zero = screen(origin);
    placeLabel(zero, "0", "#9aabbc", true);

    const drawPoint = marker => {
      const point = marker.point;
      if (marker.estimated) {
        const floor = screen([marker.world[0], -1, marker.world[2]]);
        line(point, floor, estimateColor, { "stroke-dasharray": "3 3", opacity: 0.7 });
        add("path", { d: `M ${point.x} ${point.y - 6} l 6 6 -6 6 -6 -6 z`, fill: estimateColor, stroke: "#102f2c", "data-estimate": marker.vowel });
      } else {
        add("circle", { cx: point.x, cy: point.y, r: marker.vowel === model.vowel ? 5 : 3.6,
          fill: "#191c22", stroke: referenceColor, "stroke-width": marker.vowel === model.vowel ? 2.5 : 1.5, "data-reference": marker.vowel });
      }
    };
    const points = model.markers.map(marker => {
      const [f1, f2, f3] = marker.frequencies.map((frequency, index) => 2 * frequency / model.limits[index] - 1);
      const world = [f1, f3, f2];
      return { ...marker, world, point: screen(world) };
    }).sort((a, b) => b.point.depth - a.point.depth);
    points.forEach(drawPoint);
    for (const marker of points.filter(point => !point.estimated)) {
      placeLabel(marker.point, `/${marker.vowel}/`, referenceColor);
    }
    add("circle", { cx: 13, cy: 13, r: 3.5, fill: "none", stroke: referenceColor, "stroke-width": 1.5 });
    text(22, 17, "母音参照", referenceColor);
    add("path", { d: "M89 8 l5 5 -5 5 -5 -5 z", fill: estimateColor });
    text(99, 17, "声道推定", estimateColor);
    const unit = text(width - 9, 17, "Hz", "#a5afbd");
    unit.setAttribute("text-anchor", "end");
    svg.replaceChildren(layer);
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  function reset() {
    yaw = -0.72; pitch = 0.38;
    schedule();
  }
  function rotate(dx, dy) {
    yaw += dx;
    pitch = Math.max(-1.15, Math.min(1.15, pitch + dy));
    schedule();
  }
  document.getElementById("vowelFormantReset")?.addEventListener("click", reset);
  view.addEventListener("pointerdown", event => {
    if (pointer || event.button !== 0) return;
    view.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  view.addEventListener("pointermove", event => {
    if (event.pointerId !== pointer?.id) return;
    rotate((event.clientX - pointer.x) * 0.011, (event.clientY - pointer.y) * 0.011);
    pointer.x = event.clientX; pointer.y = event.clientY;
  });
  view.addEventListener("lostpointercapture", () => { pointer = null; });
  view.addEventListener("keydown", event => {
    const turns = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] };
    if (turns[event.key]) rotate(...turns[event.key]);
    else if (event.key === "Home") reset();
    else return;
    event.preventDefault();
  });
  new ResizeObserver(schedule).observe(view);
  window.CVD_FORMANTS = {
    update(geometry, vowel, areaFunction, transfer) {
      const length = areaFunction?.vocal_tract_length_cm ?? geometry?.vocal_tract_length_cm;
      const markers = vowels.map(name => {
        const ref = name === vowel && areaFunction?.formant_target_reference
          ? areaFunction.formant_target_reference : currentVowelReference(name, length);
        return { vowel: name, frequencies: ref.target_formants_hz.slice(0, 3) };
      }).filter(marker => marker.frequencies.length === 3 && marker.frequencies.every(value => Number.isFinite(value) && value > 0));
      if (transfer !== analyzedTransfer) {
        analyzedTransfer = transfer;
        // The physical chart annotates the eight most prominent peaks up to 12 kHz.
        // Inspect the low-frequency response itself so weaker formants still appear.
        const lowBand = transfer?.spectrum?.filter(bin => bin.frequency_hz <= 6000) ?? [];
        peaks = lowBand.length >= 3
          ? selectResonancePeaks(lowBand, 180, lowBand.length).slice(0, 3).map(peak => peak.frequency_hz) : [];
      }
      if (peaks.length === 3) markers.push({ estimated: true, vowel, frequencies: peaks });
      const key = JSON.stringify([vowel, markers, Boolean(transfer)]);
      if (key === previousKey) return;
      previousKey = key;
      const limits = [0, 1, 2].map(index => {
        const max = Math.max(500, ...markers.map(marker => marker.frequencies[index]));
        return Math.ceil(max * 1.10 / 500) * 500;
      });
      model = { markers, limits, vowel };
      const values = peaks.length === 3 ? peaks.map((value, i) => `F${i + 1} ${Math.round(value)} Hz`).join(" · ")
        : transfer ? "3つの共鳴ピークを推定できません" : "解析更新待ち";
      readout.textContent = `/${vowel}/  ${values}`;
      readout.title = "選択母音の声道伝達特性から、周波数順の低次3ピークをフォルマントとして推定";
      schedule();
    },
  };
})();
