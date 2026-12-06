(() => {
  "use strict";
  const { scene, rules } = window.OhNoImLow, $ = id => document.getElementById(id);
  const stage = $("game-stage"), area = $("stage-area"), foodLayer = $("food-layer");
  const dialog = $("game-dialog"), content = $("panel-content"), items = new Map();
  const pauseButton = $("pause-button"), recordButton = $("record-button"), mouthButton = $("mouth-button");
  const toast = $("feedback"), live = $("announcer");
  let practice = false, mousePan = 0, mouseZoom = 1.18;
  let game = rules.create(), drag = null, spaceHeld = false, mouthLatched = false;
  let panel = null, panelBack = null, feedbackLeft = 0, last = performance.now();
  let inputMode = "mouse", handTracked = false, lastHand = null;
  let cameraState = "off", cameraMessage = "摄像头已关闭", cameraStartControl = null, cameraStatusText = null, cameraGestureProgress = null;
  let hoveredFood = null;
  let effectTime = 0, effectStrength = .4, reducedEffects = false, lastEffectRender = -Infinity;
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  const cursorHistory = [];
  const ghostCursors = Array.from({ length: 3 }, () => {
    const ghost = document.createElement("div"); ghost.className = "hand-cursor cursor-ghost";
    ghost.innerHTML = $("hand-cursor").innerHTML; ghost.hidden = true;
    $("cursor-ghosts").append(ghost); return ghost;
  });
  let faceState = "off", faceMessage = "开启摄像头后可使用头部视角", faceStatusText = null;
  let faceMouthOpen = false, lastViewTransform = "";
  const head = new window.OhNoImLow.HeadMotion(), view = new window.OhNoImLow.SceneView();
  let headState = head.tick(performance.now());
  const gesture = new window.OhNoImLow.HandGesture();
  const camera = new window.OhNoImLow.HandCamera($("hand-video"), onHandSample, onCameraState, onFaceSample, onFaceState);
  const suspended = () => stage.dataset.entry !== "ready" || dialog.open || document.hidden;
  const active = () => game.phase === "search" && !suspended();
  const mouthOpen = () => active() && (spaceHeld || mouthLatched || faceMouthOpen);
  const grams = value => value.toFixed(1).replace(/\.0$/, "");
  const say = message => { live.textContent = message; };
  function feedback(message, seconds = 4) {
    toast.textContent = message; feedbackLeft = seconds; toast.hidden = false; say(message);
  }
  function clearHandHover() {
    if (hoveredFood) hoveredFood.node.classList.remove("hand-hover");
    hoveredFood = null;
  }
  function updateCameraUI() {
    $("input-mode-label").textContent = inputMode === "hand"
      ? cameraState === "loading" ? "正在开启手势…" : handTracked ? "手势已识别"
        : cameraState === "error" ? "摄像头已中断" : game.phase === "intro" ? "等待手部" : "手势待命" : "鼠标操作";
    $("mode-button").textContent = inputMode === "hand" ? "互动设置" : "开启身体互动";
    $("input-mode-label").dataset.ready = String(handTracked);
    if (cameraStatusText && cameraStatusText.textContent !== cameraMessage) cameraStatusText.textContent = cameraMessage;
    if (cameraStartControl) cameraStartControl.disabled = game.phase === "intro" && (!handTracked || !lastHand?.ready);
    if (cameraGestureProgress) {
      const progress = handTracked && lastHand?.thumbsUp ? lastHand.thumbProgress : 0;
      cameraGestureProgress.style.setProperty("--thumb-progress", String(progress || 0));
      cameraGestureProgress.setAttribute("aria-valuenow", String(Math.round((progress || 0) * 100)));
    }
    const faceLabel = faceState === "error" ? "面部功能未启用" : headState.calibrated
      ? headState.tracked ? "头部视角已就绪" : "视角保持中" : faceState === "ready" ? "正视屏幕，校准视角" : "面部识别准备中";
    $("face-mode-label").hidden = inputMode !== "hand";
    if ($("face-mode-label").textContent !== faceLabel) $("face-mode-label").textContent = faceLabel;
    if (faceStatusText) {
      const message = faceState === "error" ? faceMessage + " 仍可使用手势，按空格张嘴。"
        : headState.calibrated ? headState.tracked ? "视角已就绪：靠近放大、后退缩小，左右转头查看；张嘴即可进食。"
          : "面部暂未识别，保持当前视角。游戏继续，空格仍可张嘴。"
        : faceState === "ready" ? "自然坐好并正视屏幕约一秒，正在校准视角…" : faceMessage;
      if (faceStatusText.textContent !== message) faceStatusText.textContent = message;
    }
  }
  function onFaceState(state, message) {
    faceState = state; faceMessage = message;
    if (state !== "ready") { head.update(null, performance.now()); faceMouthOpen = false; }
    updateCameraUI();
  }
  function onFaceSample(face, timestamp) {
    if (inputMode !== "hand") return;
    if (document.hidden || !document.hasFocus()) { head.disarmMouth(); faceMouthOpen = false; return; }
    head.update(face, timestamp);
    if (!active()) head.disarmMouth();
  }
  function applyView(now) {
    headState = head.tick(now);
    if (inputMode === "hand") view.set(headState.zoom, headState.pan);
    else view.set(mouseZoom, mousePan);
    faceMouthOpen = inputMode === "hand" && headState.tracked && headState.mouthOpen;
    if (!active()) { head.disarmMouth(); faceMouthOpen = false; }
    const transform = view.transformCSS();
    if (transform !== lastViewTransform) { $("world-layer").style.transform = transform; lastViewTransform = transform; }
  }
  function onCameraState(state, message) {
    cameraState = state; cameraMessage = message;
    if (["error", "off", "loading"].includes(state)) {
      handTracked = false; gesture.reset(); lastHand = null;
      head.update(null, performance.now()); faceMouthOpen = false;
      clearHandHover(); closeMouth();
      if (drag?.kind === "hand") finishDrag(true);
    }
    updateCameraUI();
  }
  function onHandSample(points, timestamp, aspect) {
    if (inputMode !== "hand") return;
    if (document.hidden || !document.hasFocus()) {
      gesture.disarm(); lastHand = null; updateCameraUI(); return;
    }
    const sample = gesture.update(points, timestamp, aspect);
    handTracked = sample.tracked; lastHand = sample;
    if (!sample.tracked) {
      if (!["error", "loading"].includes(cameraState)) cameraMessage = game.phase === "intro"
        ? "把一只手放到镜头前，竖起大拇指并保持片刻，即可开始。"
        : "手已离开画面，游戏继续。需要拿取时再伸手即可。";
      clearHandHover();
      if (drag?.kind === "hand") { finishDrag(true); closeMouth(); }
      updateCameraUI(); return;
    }
    cameraMessage = panel === "camera"
      ? sample.thumbsUp ? "保持点赞，马上" + (game.phase === "intro" ? "开始寻找" : "继续游戏") + "…"
        : "已识别到手，竖起大拇指并保持片刻，即可" + (game.phase === "intro" ? "开始寻找。" : "继续游戏。")
      : "手势已识别。食指移动，捏合拿起，松开放下。";
    updateCameraUI();
    if (sample.thumbConfirmed && dialog.open && panel === "camera") {
      startWithHand(true); return;
    }
    const cursor = $("hand-cursor");
    cursor.style.left = sample.x * 100 + "%"; cursor.style.top = sample.y * 100 + "%";
    cursorHistory.unshift({ x: sample.x, y: sample.y }); cursorHistory.length = Math.min(cursorHistory.length, 8);
    cursor.classList.toggle("is-pinching", sample.pinching);
    if (!active()) { clearHandHover(); return; }
    clearHandHover();
    if (!drag) {
      // Follow the actual tabletop stacking order when small items overlap.
      for (const node of Array.from(foodLayer.children).reverse()) {
        const item = items.get(node.dataset.foodId);
        if (!item || node.hidden || node.disabled) continue;
        const center = view.worldToScreen(item);
        if (Math.abs(sample.x - center.x) <= item.width * view.scaleX / 2 + .008 && Math.abs(sample.y - center.y) <= item.height * view.zoom / 2 + .008) {
          hoveredFood = item; node.classList.add("hand-hover"); break;
        }
      }
      if (sample.pressed && hoveredFood) {
        const center = view.worldToScreen(hoveredFood);
        beginDrag(hoveredFood, "hand", null, sample.x - center.x, sample.y - center.y);
      }
    }
    if (drag?.kind === "hand") {
      moveDrag(sample.x - drag.dx, sample.y - drag.dy);
      if (sample.released && drag?.kind === "hand") finishDrag(false);
    }
  }
  function stopHandMode() {
    inputMode = "mouse"; camera.stop(); gesture.reset(); lastHand = null;
    handTracked = false; clearHandHover(); closeMouth();
    if (drag?.kind === "hand") finishDrag(true);
    head.reset(); faceState = "off"; faceMouthOpen = false;
    updateCameraUI(); last = performance.now();
  }
  function beginCamera() {
    inputMode = "hand"; handTracked = false; lastHand = null; gesture.reset();
    head.reset(); faceState = "loading"; faceMessage = "正在加载本地面部识别…"; faceMouthOpen = false;
    clearHandHover(); camera.start();
  }
  function startWithHand(thumbConfirmed = false) {
    if (panel !== "camera" || !dialog.open || document.hidden || !document.hasFocus()) return;
    if (game.phase === "intro") {
      if (!handTracked || (!thumbConfirmed && !lastHand?.ready)) return;
      rules.start(game);
    }
    closePanel(); render();
    say("松开手指后，用食指移动、捏合拿起食品。");
  }
  function useMouse(practiceMode = false) {
    practice = practiceMode;
    stopHandMode(); if (game.phase === "intro") rules.start(game);
    closePanel(); render();
  }
  $("mode-button").addEventListener("click", () => {
    openPanel("camera"); if (inputMode !== "hand" || !camera.running) beginCamera();
  });
  window.addEventListener("pagehide", () => camera.stop(false));
  function place(item) {
    item.node.style.left = item.x * 100 + "%"; item.node.style.top = item.y * 100 + "%";
    item.node.style.width = item.width * 100 + "%"; item.node.style.height = item.height * 100 + "%";
  }
  for (const food of [...scene.foods, ...scene.props]) {
    const node = document.createElement("button");
    node.type = "button"; node.className = "food"; node.dataset.foodId = food.id;
    node.dataset.standing = String(Boolean(food.standing));
    node.setAttribute("aria-label", food.name); node.setAttribute("aria-describedby", "keyboard-help");
    node.style.width = food.width * 100 + "%"; node.style.height = food.height * 100 + "%";
    const shadow = document.createElement("span"); shadow.className = "food-shadow";
    shadow.setAttribute("aria-hidden", "true");
    const image = document.createElement("img"); image.className = "food-art";
    image.src = "./assets/" + (food.carbs === undefined ? "props/" : "foods/") + food.asset; image.alt = ""; image.draggable = false;
    if (food.spriteFrame) {
      const frame = food.spriteFrame;
      node.dataset.raster = "true";
      Object.assign(image.style, { inset: "auto", left: -100 * frame.x / frame.width + "%",
        top: -100 * frame.y / frame.height + "%", width: 100 * frame.sourceWidth / frame.width + "%",
        height: 100 * frame.sourceHeight / frame.height + "%" });
    }
    node.append(shadow, image); foodLayer.append(node);
    const item = { ...food, node }; items.set(food.id, item); place(item);
    node.addEventListener("pointerdown", event => {
      if (!active() || drag || event.button !== 0 || node.disabled) return;
      event.preventDefault(); node.focus({ preventScroll: true });
      const point = toStage(event), center = view.worldToScreen(item);
      beginDrag(item, "pointer", event.pointerId, point.x - center.x, point.y - center.y);
      node.setPointerCapture(event.pointerId);
    });
    node.addEventListener("pointermove", event => {
      if (!drag || drag.id !== food.id || drag.pointerId !== event.pointerId) return;
      const point = toStage(event); moveDrag(point.x - drag.dx, point.y - drag.dy);
    });
    node.addEventListener("pointerup", event => {
      if (drag && drag.pointerId === event.pointerId && !tryEat()) finishDrag(false);
    });
    node.addEventListener("pointercancel", () => finishDrag(true));
    node.addEventListener("lostpointercapture", () => {
      if (drag && drag.id === food.id && drag.kind === "pointer") finishDrag(true);
    });
    node.addEventListener("keydown", event => {
      if (event.key === "Enter" && active()) {
        event.preventDefault(); if (drag) finishDrag(false); else beginDrag(item, "keyboard");
      }
    });
  }
  function navigate(panDelta, zoomDelta = 0) {
    if (!active() || inputMode !== "mouse") return;
    mousePan = Math.max(-1, Math.min(1, mousePan + panDelta));
    mouseZoom = Math.max(1, Math.min(1.55, mouseZoom + zoomDelta));
    applyView(performance.now());
  }
  $("view-left").addEventListener("click", () => navigate(-.5));
  $("view-right").addEventListener("click", () => navigate(.5));
  $("view-center").addEventListener("click", () => { if (active()) { mousePan = 0; mouseZoom = 1.18; applyView(performance.now()); } });
  $("view-out").addEventListener("click", () => navigate(0, -.1));
  $("view-in").addEventListener("click", () => navigate(0, .1));
  $("practice-start").addEventListener("click", resetGame);
  stage.addEventListener("wheel", event => {
    if (!active() || inputMode !== "mouse") return;
    event.preventDefault(); navigate(0, event.deltaY > 0 ? -.06 : .06);
  }, { passive: false });
  function toStage(event) {
    const box = stage.getBoundingClientRect();
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
  }
  function beginDrag(item, kind, pointerId = null, dx = 0, dy = 0) {
    const center = view.worldToScreen(item);
    drag = { id: item.id, kind, pointerId, dx, dy, fromX: item.x, fromY: item.y,
      screenX: center.x, screenY: center.y, screenWidth: item.width * view.scaleX, screenHeight: item.height * view.zoom };
    $("drag-layer").append(item.node); item.node.classList.add("is-held");
    placeHeld(item);
    item.node.focus({ preventScroll: true });
    item.node.setAttribute("aria-pressed", "true");
    feedback("已拿起" + item.name + (item.carbs === undefined ? "，松开放到桌面其他位置。" : "，送到嘴边并张嘴吃下。"), 2); renderMouth();
  }
  function moveDrag(x, y) {
    if (!drag || !active()) return;
    const item = items.get(drag.id);
    drag.screenX = Math.max(drag.screenWidth / 2, Math.min(1 - drag.screenWidth / 2, x));
    drag.screenY = Math.max(drag.screenHeight / 2, Math.min(1 - drag.screenHeight / 2, y));
    placeHeld(item); renderMouth(); tryEat();
  }
  function placeHeld(item) {
    item.node.style.left = drag.screenX * 100 + "%"; item.node.style.top = drag.screenY * 100 + "%";
    item.node.style.width = drag.screenWidth * 100 + "%"; item.node.style.height = drag.screenHeight * 100 + "%";
  }
  function finishDrag(cancelled) {
    if (!drag) return;
    const previous = drag, item = items.get(previous.id);
    const closedMouthDrop = item.carbs !== undefined && !cancelled && active() && inMouth(item) && !mouthOpen();
    const propAtMouth = item.carbs === undefined && !cancelled && inMouth(item);
    drag = null;
    const point = cancelled ? { x: previous.fromX, y: previous.fromY }
      : view.screenToWorld({ x: previous.screenX, y: previous.screenY });
    item.x = cancelled ? point.x : Math.max(item.width / 2, Math.min(1 - item.width / 2, point.x));
    item.y = cancelled ? point.y : Math.max(.24 + item.height / 2, Math.min(.74 - item.height / 2, point.y));
    item.node.classList.remove("is-held"); item.node.removeAttribute("aria-pressed");
    if (previous.pointerId !== null && item.node.hasPointerCapture(previous.pointerId)) item.node.releasePointerCapture(previous.pointerId);
    foodLayer.append(item.node); place(item); renderMouth();
    if (!cancelled && active()) item.node.focus({ preventScroll: true });
    if (!cancelled && !propAtMouth && !closedMouthDrop) feedback("已放下" + item.name + "，位置已保留。", 2);
    if (propAtMouth) feedback(item.name + "是日用品，可以移动，但不能进食。", 4);
    if (closedMouthDrop) feedback("还没有吃下：拿起食品，张嘴或按住空格。", 4);
  }
  function inMouth(item) { return Boolean(drag && drag.id === item.id && drag.screenX >= .405 && drag.screenX <= .595 && drag.screenY >= .795 && drag.screenY <= .985); }
  function tryEat() {
    if (!drag || !mouthOpen()) return false;
    const item = items.get(drag.id);
    if (!inMouth(item) || item.carbs === undefined) return false;
    if (practice) {
      finishDrag(true); closeMouth();
      feedback("练习成功：已完成拿取和进食动作。可以继续探索，准备好后正式开始。", 8);
      return true;
    }
    if (!rules.eat(game, item.id)) return false;
    const previous = drag; drag = null;
    if (previous.pointerId !== null && item.node.hasPointerCapture(previous.pointerId)) item.node.releasePointerCapture(previous.pointerId);
    item.node.classList.remove("is-held"); item.node.classList.add("is-eaten");
    item.node.disabled = true; item.node.setAttribute("aria-hidden", "true"); item.node.removeAttribute("aria-pressed");
    closeMouth(); stage.focus({ preventScroll: true }); toast.hidden = true; feedbackLeft = 0;
    say("已吃下" + item.name + "，正在等待本次模拟结果。"); render(); return true;
  }
  function closeMouth() { spaceHeld = false; mouthLatched = false; faceMouthOpen = false; head.disarmMouth(); renderMouth(); }
  function renderMouth() {
    const open = mouthOpen();
    $("mouth-open").setAttribute("display", open ? "inline" : "none");
    $("mouth-closed").setAttribute("display", open ? "none" : "inline");
    mouthButton.setAttribute("aria-pressed", String(open)); mouthButton.setAttribute("aria-label", open ? "闭嘴" : "张嘴");
    mouthButton.classList.toggle("is-target", Boolean(drag && inMouth(items.get(drag.id))));
    $("mouth-prompt").hidden = !(active() && drag && inMouth(items.get(drag.id)));
    $("mouth-prompt").textContent = drag && items.get(drag.id).carbs === undefined ? "这是日用品 · 松开放回桌面" : open ? "已张嘴 · 食品送入即可吃下" : inputMode === "hand" && faceState === "ready" ? "张嘴吃下 · 空格也可以" : "按住空格张嘴";
  }
  mouthButton.addEventListener("click", () => {
    if (active()) { mouthLatched = !mouthLatched; renderMouth(); tryEat(); }
  });
  document.addEventListener("keydown", event => {
    if (!drag && active() && inputMode === "mouse" && ["ArrowLeft", "ArrowRight", "+", "-", "="].includes(event.key)) {
      event.preventDefault(); navigate(event.key === "ArrowLeft" ? -.18 : event.key === "ArrowRight" ? .18 : 0, ["+", "="].includes(event.key) ? .06 : event.key === "-" ? -.06 : 0);
    }
    if (event.code === "Space" && active() && (!event.target.closest("button") || event.target.closest(".food"))) {
      event.preventDefault(); spaceHeld = true; renderMouth(); tryEat();
    }
    if (drag && drag.kind === "keyboard" && active()) {
      const delta = event.shiftKey ? .04 : .015;
      const moves = { ArrowLeft: [-delta, 0], ArrowRight: [delta, 0], ArrowUp: [0, -delta], ArrowDown: [0, delta] };
      if (moves[event.key]) { event.preventDefault(); moveDrag(drag.screenX + moves[event.key][0], drag.screenY + moves[event.key][1]); }
      else if (event.key === "Escape") { event.preventDefault(); finishDrag(true); }
    } else if (event.key === "Escape" && !dialog.open && ["search", "waiting", "fading"].includes(game.phase)) {
      event.preventDefault(); openPanel("pause");
    }
  });
  document.addEventListener("keyup", event => { if (event.code === "Space") { spaceHeld = false; renderMouth(); } });
  function autoPause() {
    closeMouth(); finishDrag(true); gesture.disarm(); lastHand = null; updateCameraUI();
    if (!dialog.open && ["search", "waiting", "fading"].includes(game.phase)) openPanel("pause");
    last = performance.now();
  }
  window.addEventListener("blur", autoPause);
  document.addEventListener("visibilitychange", () => { if (document.hidden) autoPause(); last = performance.now(); });
  function action(label, callback, secondary = false) {
    const button = document.createElement("button"); button.type = "button";
    button.className = "candy-button" + (secondary ? " secondary" : "");
    button.textContent = label; button.addEventListener("click", callback); return button;
  }
  function closePanel() {
    gesture.disarm(); head.disarmMouth(); faceMouthOpen = false; clearHandHover();
    dialog.close(); panel = null; panelBack = null; stage.dataset.suspended = "false"; last = performance.now();
    (game.phase === "search" ? stage : recordButton).focus({ preventScroll: true });
  }
  function returnFromPanel() { const back = panelBack; if (back) openPanel(back); else closePanel(); }
  function resetGame() {
    finishDrag(true); closeMouth(); practice = false; mousePan = 0; mouseZoom = 1.18; game = rules.create(); rules.start(game);
    for (const item of items.values()) {
      const original = [...scene.foods, ...scene.props].find(food => food.id === item.id); item.x = original.x; item.y = original.y;
      item.node.hidden = false; item.node.disabled = false; item.node.classList.remove("is-eaten");
      item.node.removeAttribute("aria-hidden"); item.node.removeAttribute("aria-pressed"); foodLayer.append(item.node); place(item);
    }
    effectStrength = .4; effectTime = 0; cursorHistory.length = 0;
    feedbackLeft = 0; toast.hidden = true; closePanel(); render(); say("新的一局开始了。在桌面中寻找食品。");
  }
  function openPanel(type, back = null) {
    finishDrag(true); closeMouth(); gesture.disarm(); clearHandHover();
    cameraStartControl = null; cameraStatusText = null; cameraGestureProgress = null; faceStatusText = null; panel = type; panelBack = back; stage.dataset.suspended = "true";
    content.replaceChildren(); dialog.dataset.panel = type;
    const icon = document.createElement("div"); icon.className = "panel-emblem"; icon.setAttribute("aria-hidden", "true");
    const heading = document.createElement("h1"); heading.id = "panel-title";
    const subtitle = document.createElement("p"); subtitle.className = "panel-subtitle";
    const body = document.createElement("div"); body.className = "panel-body";
    const buttons = document.createElement("div"); buttons.className = "panel-actions";
    content.append(icon, heading, subtitle, body, buttons);
    if (type === "intro") {
      icon.textContent = "♥"; heading.textContent = "Oh No, I’m Low!";
      subtitle.textContent = "探索桌面，挪开遮挡物，分次补充并观察身体变化。";
      body.innerHTML = '<ol class="instruction-list"><li><span>01</span><div><strong>自然坐好，点赞开始</strong><p>开启摄像头，正视屏幕约一秒，再竖起拇指开始。</p></div></li><li><span>02</span><div><strong>转头寻找，捏合拿取</strong><p>食品散落在左右桌角。靠近辨认、转头寻找；所有独立物品都能捏合拿起、松开放下。</p></div></li><li><span>03</span><div><strong>分次补充，观察变化</strong><p>把食品送到进食区后张嘴；每次补充后等待，未恢复就继续寻找。等待时可放下手。</p></div></li></ol><p class="simulation-note">本游戏为简化模拟，不能用于判断真实血糖或决定补糖量。也可全程使用鼠标与空格。</p>';
      buttons.append(action("开启摄像头", () => { openPanel("camera"); beginCamera(); }), action("使用鼠标开始", () => useMouse(), true), action("不计时熟悉操作", () => useMouse(true), true));
    } else if (type === "camera") {
      icon.textContent = "👍";
      heading.textContent = game.phase === "intro" ? "点赞，开始寻找" : "点赞，继续游戏";
      subtitle.textContent = "一只手就够了。其余四指握拢，拇指朝上，保持片刻。";
      body.innerHTML = '<div class="thumb-start-guide"><strong>保持点赞，进度填满后自动开始</strong><span class="thumb-start-progress" role="progressbar" aria-label="点赞确认进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></span></div><div class="hand-instructions"><p><strong>头部查看</strong><span>前后缩放 · 左右转头</span></p><p><strong>捏合／松开</strong><span>拿起／放下物品</span></p><p><strong>真实张嘴</strong><span>空格或点击也可以</span></p></div>';
      cameraGestureProgress = body.querySelector(".thumb-start-progress");
      cameraStatusText = document.createElement("p"); cameraStatusText.className = "camera-status";
      cameraStatusText.setAttribute("role", "status"); body.append(cameraStatusText);
      faceStatusText = document.createElement("p"); faceStatusText.className = "face-status";
      faceStatusText.setAttribute("role", "status"); body.append(faceStatusText);
      const privacy = document.createElement("p"); privacy.className = "simulation-note";
      privacy.textContent = "画面仅在本机识别，不显示、不保存、不上传。开始后可随时放下手，寻找与补糖等待照常进行；随时可改用鼠标。";
      body.append(privacy);
      cameraStartControl = action(game.phase === "intro" ? "点击开始（备用）" : "点击继续（备用）", () => startWithHand(), true);
      cameraStartControl.disabled = true;
      buttons.append(cameraStartControl, action("校准视角", () => {
        head.recalibrate(); faceMouthOpen = false; feedback("自然坐好，正视屏幕约一秒，视角会自动校准。"); updateCameraUI();
      }, true), action("重新开启摄像头", beginCamera, true), action("改用鼠标", useMouse, true));
      if (game.phase !== "intro") buttons.append(action("重新开始这一局", resetGame, true));
      updateCameraUI();
    } else if (type === "pause") {
      icon.textContent = "Ⅱ"; heading.textContent = "暂停一下"; subtitle.textContent = "寻找、等待和状态变化都已暂停。";
      buttons.append(action("继续游戏", closePanel), action("查看补充记录", () => openPanel("records", "pause"), true));
      buttons.append(action(reducedEffects ? "恢复完整感受效果" : "减弱感受效果", () => {
        reducedEffects = !reducedEffects; render(); openPanel("pause");
      }, true));
      if (inputMode === "hand") buttons.append(action("互动设置", () => openPanel("camera"), true));
    } else if (type === "restart") {
      icon.textContent = "↻"; heading.textContent = "重新开始这一局？";
      subtitle.textContent = "桌面食品会回到原位，本局补充记录将清空。";
      buttons.append(action("重新开始", resetGame), action("返回", returnFromPanel, true));
    } else if (type === "records") {
      icon.textContent = "♡"; heading.textContent = "补充记录"; subtitle.textContent = "查看记录时已暂停";
      if (!game.records.length) {
        const empty = document.createElement("p"); empty.className = "empty-record";
        empty.textContent = "本局还没有吃下食品。返回桌面后继续寻找吧。"; body.append(empty);
      } else {
        const table = document.createElement("table");
        table.innerHTML = '<caption class="sr-only">本局已吃食品与碳水记录</caption><thead><tr><th scope="col">食物</th><th scope="col">已吃份量</th><th scope="col">碳水</th></tr></thead>';
        const tbody = document.createElement("tbody");
        for (const row of game.records) {
          const tr = document.createElement("tr"), name = document.createElement("th"); name.scope = "row";
          const image = document.createElement("img"); image.src = "./assets/foods/" + row.asset; image.alt = "";
          const text = document.createElement("span"); text.textContent = row.name; name.append(image, text);
          const portion = document.createElement("td"); portion.textContent = row.portion;
          const carbs = document.createElement("td"); carbs.textContent = grams(row.carbs) + "g";
          tr.append(name, portion, carbs); tbody.append(tr);
        }
        table.append(tbody); const wrap = document.createElement("div"); wrap.className = "record-table";
        wrap.append(table); body.append(wrap);
      }
      const total = document.createElement("p"); total.className = "record-total";
      total.innerHTML = '<span>碳水合计</span><strong>' + grams(rules.totalCarbs(game)) + 'g</strong>'; body.append(total);
      const bars = document.createElement("div"); bars.className = "record-status";
      for (const [label, level] of [["开始时", rules.config.initial], ["当前", rules.displayLevel(game)]]) {
        const row = document.createElement("div"); row.className = "status-row";
        const name = document.createElement("span"); name.textContent = label;
        const bar = document.createElement("span"); bar.className = "mini-track"; bar.setAttribute("role", "img");
        bar.setAttribute("aria-label", label + "的模拟身体状态");
        const fill = document.createElement("span"); fill.style.width = rules.ratio(level) * 100 + "%";
        if (level >= rules.config.recovery) fill.className = "restored";
        bar.append(fill); row.append(name, bar); bars.append(row);
      }
      body.append(bars);
      const note = document.createElement("p"); note.className = "simulation-note";
      note.textContent = "碳水为本游戏预设食品的近似值，实际产品和个人反应会有差异。"; body.append(note);
      buttons.append(action(back === "ending" ? "返回本局结果" : back === "pause" ? "返回暂停界面" : "返回桌面", returnFromPanel));
    } else if (type === "ending") {
      const recovered = game.phase === "recovered";
      icon.textContent = recovered ? "♥" : "♡"; icon.classList.toggle("broken", !recovered);
      heading.textContent = recovered ? "本局状态已恢复" : "GAME OVER";
      subtitle.textContent = recovered ? "经过多次补充，你完成了这一局。" : "寻找时间耗尽，模拟状态尚未恢复。";
      const recap = document.createElement("p"); recap.className = "ending-recap";
      recap.textContent = !game.records.length ? "本局没有吃下食品。下次可以先不计时练习，再探索两侧桌角。"
        : "本局摄入：" + game.records.map(row => row.name + "（" + grams(row.carbs) + "g）").join("、") + "。"
          + (rules.totalCarbs(game) === 0 ? "所选食品未提供碳水补充。" : recovered ? "每次等待中的身体变化，反映了本局的补充过程。" : "这些补充仍未使本局状态恢复；下次尝试更早探索其他区域。");
      body.append(recap);
      const note = document.createElement("p"); note.className = "simulation-note";
      note.textContent = recovered ? "本局结果来自简化的游戏规则，不代表现实中相同食品会带来相同变化。"
        : "现实中的严重低血糖需要他人协助。失去意识时，不应继续喂食或饮水。";
      body.append(note); buttons.append(action("再玩一次", resetGame), action("查看补充记录", () => openPanel("records", "ending"), true));
      if (inputMode === "hand") buttons.append(action("关闭摄像头", () => { stopHandMode(); openPanel("ending"); }, true));
    }
    if (!dialog.open) dialog.showModal();
    const focusTarget = ["records", "camera"].includes(type) ? heading : buttons.querySelector("button");
    focusTarget.tabIndex = ["records", "camera"].includes(type) ? -1 : 0; focusTarget.focus({ preventScroll: true });
    last = performance.now(); render();
  }
  dialog.addEventListener("cancel", event => {
    event.preventDefault(); if (["records", "restart"].includes(panel)) returnFromPanel(); else if (panel === "pause") closePanel();
  });
  pauseButton.addEventListener("click", () => openPanel("pause"));
  recordButton.addEventListener("click", () => openPanel("records"));
  $("restart-button").addEventListener("click", () => openPanel("restart"));
  function render() {
    const level = rules.displayLevel(game), ratio = rules.ratio(level), isWaiting = game.phase === "waiting";
    const remaining = rules.remainingSearchSeconds(game);
    const timerText = remaining === null ? "--:--"
      : String(Math.floor(remaining / 60)).padStart(2, "0") + ":" + String(remaining % 60).padStart(2, "0");
    const timerLabel = practice ? "不计时练习" : game.phase === "recovered" ? "已恢复"
      : ["fading", "gameover"].includes(game.phase) ? "时间到"
      : suspended() ? "已暂停" : isWaiting ? "等待中" : "寻找倒计时";
    if ($("search-time").textContent !== timerText) $("search-time").textContent = timerText;
    $("search-timer-label").textContent = timerLabel;
    const timerAccess = timerLabel + " " + timerText;
    if ($("search-timer-access").textContent !== timerAccess) $("search-timer-access").textContent = timerAccess;
    stage.dataset.phase = game.phase; stage.dataset.suspended = String(suspended());
    $("ui-status-progress").setAttribute("width", String(Math.max(0, 440 * ratio)));
    $("ui-status-progress").setAttribute("fill", level >= rules.config.recovery ? "#7ce6a1" : level < rules.config.danger ? "#fa6d9e" : "url(#ui-amber)");
    $("ui-time-progress").setAttribute("width", String(1432 * rules.timeRatio(game)));
    $("ui-time-progress").setAttribute("fill", remaining !== null && remaining <= 15 ? "#ff687e" : "url(#ui-amber)");
    renderSymptoms();
    $("status-description").textContent = level >= rules.config.recovery ? "本局模拟状态已恢复" : level < rules.config.danger ? "本局模拟状态正在接近危险" : "本局模拟状态尚未恢复";
    $("waiting-layer").hidden = !isWaiting;
    $("practice-start").hidden = !practice;
    $("view-controls").hidden = inputMode === "hand";
    $("view-position").textContent = (inputMode === "hand" ? "转头探索" : "左右键查看 · 滚轮缩放") + " · " + (view.pan < -.35 ? "桌面左侧" : view.pan > .35 ? "桌面右侧" : "正前方");
    for (const button of $("view-controls").querySelectorAll("button")) button.disabled = !active();
    if (isWaiting) {
      const food = scene.foods.find(item => item.id === game.pending.foodId);
      $("waiting-label").textContent = "已摄入" + food.name + " · 正在观察变化";
      $("waiting-detail").textContent = "本次碳水 " + grams(food.carbs) + "g · 还需 " + Math.ceil(rules.config.waitSeconds - game.waitElapsed) + " 秒 · 可以放下手";
      const progress = game.waitElapsed / rules.config.waitSeconds;
      $("clock-progress").style.strokeDashoffset = String(452.389 * progress);
      $("clock-minute").setAttribute("transform", "rotate(" + (360 * progress) + " 120 120)");
    }
    const fade = game.phase === "gameover" ? 1 : game.phase === "fading" ? game.fadeElapsed / rules.config.fadeSeconds : 0;
    $("scene-shade").style.opacity = String(fade * .9);
    pauseButton.disabled = !["search", "waiting", "fading"].includes(game.phase);
    $("restart-button").disabled = game.phase === "intro"; recordButton.disabled = game.phase === "intro";
    mouthButton.disabled = !active();
    $("mode-button").disabled = stage.dataset.entry !== "ready" || ["recovered", "gameover"].includes(game.phase);
    $("hand-cursor").hidden = inputMode !== "hand" || !handTracked || !active();
    updateCameraUI();
    $("interaction-hint").textContent = inputMode === "hand"
      ? isWaiting ? "可以放下手 · 等待状态变化 · Esc 暂停" : "转头查看 · 捏合拿取 · 张嘴进食 · Esc 暂停"
      : "所有物品可拾放 · 左右键查看 · 滚轮缩放 · 空格张嘴 · Esc 暂停";
    for (const item of items.values()) {
      const eaten = game.consumed.includes(item.id); item.node.disabled = eaten || !active();
      if (eaten && (!isWaiting || game.pending.foodId !== item.id || game.waitElapsed >= .35)) item.node.hidden = true;
    }
    $("ui-hint-face").textContent = isWaiting ? "稍等片刻" : game.phase === "fading" ? "身体状态正在变差" : inputMode === "hand" ? "前后缩放 · 左右转头查看" : "转头或切换视角 · 寻找桌角食品";
    $("ui-hint-hand-mouth").textContent = isWaiting ? inputMode === "hand" ? "可以放下手等待" : "可查看补充记录"
      : inputMode === "hand" ? "捏合抓取 · 张嘴进食" : "空格张嘴 · 也可点击嘴巴";
    renderMouth();
  }
  function renderSymptoms() {
    const now = performance.now();
    if (now - lastEffectRender < 33) return;
    lastEffectRender = now;
    const amount = reducedEffects ? Math.min(effectStrength, .35) : effectStrength;
    const moving = !motionPreference.matches && !reducedEffects;
    stage.style.setProperty("--symptom-dark", String(.04 + .55 * amount * amount));
    stage.style.setProperty("--symptom-blur", (2.6 * amount * amount).toFixed(2) + "px");
    stage.style.setProperty("--symptom-clear", (68 - amount * 28).toFixed(1) + "%");
    stage.style.setProperty("--symptom-breath", String(moving ? .025 * amount * (1 + Math.sin(effectTime * 2)) : 0));
    stage.style.setProperty("--food-tremor-x", (moving ? Math.sin(effectTime * 19) * amount * 3 : 0).toFixed(2) + "px");
    stage.style.setProperty("--food-tremor-y", (moving ? Math.sin(effectTime * 23) * amount * 2 : 0).toFixed(2) + "px");
    stage.dataset.symptom = amount >= .78 ? "3" : amount >= .55 ? "2" : "1";
    $("symptom-offset-red").setAttribute("dx", String(amount * amount * 2.5));
    $("symptom-offset-cyan").setAttribute("dx", String(-amount * amount * 2.5));
    for (let i = 0; i < ghostCursors.length; i++) {
      const point = cursorHistory[Math.min(cursorHistory.length - 1, (i + 1) * 2)];
      const ghost = ghostCursors[i]; ghost.hidden = !moving || !point || inputMode !== "hand" || !handTracked || !active();
      if (point) { ghost.style.left = point.x * 100 + "%"; ghost.style.top = point.y * 100 + "%"; ghost.style.opacity = String(amount * .32 / (i + 1)); }
    }
  }
  function frame(now) {
    const seconds = Math.max(0, (now - last) / 1000); last = now;
    applyView(now);
    const before = game.phase, beforeLevel = game.level; rules.tick(game, seconds, suspended() || practice);
    if (!suspended()) {
      effectTime += seconds;
      effectStrength += (rules.symptomStrength(game) - effectStrength) * (1 - Math.exp(-seconds / 1.2));
    }
    if (!suspended() && feedbackLeft > 0) { feedbackLeft -= seconds; if (feedbackLeft <= 0) toast.hidden = true; }
    if (game.phase !== before) {
      if (game.phase === "search") {
        const food = scene.foods.find(item => item.id === game.pending.foodId);
        const message = food.carbs === 0 ? food.name + "：本次碳水为 0g，未提供补充；观察其他食品。"
          : food.firstResponse < 1 ? food.name + "：本次模拟反应较慢，尚未恢复；继续寻找。"
          : food.name + (game.level > game.pending.from ? "：状态有所改善，尚未恢复；继续寻找。" : "：本次补充仍未抵消状态下降；继续寻找。");
        feedback(message + " 剩余寻找时间已更新。", 7);
      }
      else if (game.phase === "fading") { finishDrag(true); closeMouth(); feedback("身体状态正在变差……", 2); }
      else if (["recovered", "gameover"].includes(game.phase)) { toast.hidden = true; feedbackLeft = 0; openPanel("ending"); }
    } else if (game.phase === "search" && beforeLevel >= rules.config.danger && game.level < rules.config.danger) {
      feedback("身体状态正在变差，继续在桌面寻找。", 5);
    }
    if (active() && faceMouthOpen && drag) tryEat();
    render(); requestAnimationFrame(frame);
  }
  function fitStage() {
    finishDrag(true); const style = getComputedStyle(area);
    const width = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (width <= 0 || height <= 0) return;
    const scale = Math.min(width / scene.width, height / scene.height);
    stage.style.width = scene.width * scale + "px"; stage.style.height = scene.height * scale + "px";
  }
  if ("ResizeObserver" in window) new ResizeObserver(fitStage).observe(area); else window.addEventListener("resize", fitStage);
  fitStage(); applyView(performance.now()); render();
  const ready = async image => {
    if (!image.complete) await new Promise((resolve, reject) => {
      image.addEventListener("load", resolve, { once: true });
      image.addEventListener("error", reject, { once: true });
    });
    if (!image.naturalWidth) throw new Error(image.src);
    if (image.decode) await image.decode();
  };
  Promise.all(Array.from(stage.querySelectorAll("img"), ready)).then(async () => {
    stage.dataset.ready = "true"; stage.setAttribute("aria-busy", "false");
    $("loading-message").hidden = true; stage.dataset.entry = "revealing";
    // Resolve the entrance itself, rather than delaying an already-loaded scene.
    if (stage.getAnimations) await Promise.all(stage.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
    stage.dataset.entry = "ready"; last = performance.now();
    openPanel("intro"); requestAnimationFrame(frame);
  }).catch(() => {
    stage.setAttribute("aria-busy", "false");
    $("loading-message").textContent = "有素材未能加载，请刷新重试，或检查 assets 文件夹是否完整。";
  });
})();
