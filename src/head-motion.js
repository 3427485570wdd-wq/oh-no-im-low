/* Local face-pose, mouth and scene geometry; no camera or DOM dependencies. */
(() => {
  "use strict";
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const BASE_ZOOM = 1.18, MIN_ZOOM = 1, MAX_ZOOM = 1.55, LOST_AFTER = 300;
  const median = values => {
    const sorted = values.slice().sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const angleDifference = (angle, neutral) => ((angle - neutral + 540) % 360) - 180;
  function poseOf(face) {
    const matrix = face?.matrix, values = matrix?.data, landmarks = face?.landmarks;
    if (!Array.isArray(landmarks) || landmarks.length < 468 ||
        landmarks.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) ||
        matrix?.rows !== 4 || matrix.columns !== 4 || values?.length !== 16 ||
        Array.from(values).some(value => !Number.isFinite(value))) return null;
    // The bundled FaceLandmarker copies MatrixData.packed_data without transposing.
    // MatrixData's default is column-major; the affine bottom row is [0, 0, 0, 1].
    // Sources: mediapipe/framework/formats/matrix_data.proto and matrix.cc;
    // mediapipe/tasks/web/vision/face_landmarker/face_landmarker.ts.
    if (Math.abs(values[3]) > .001 || Math.abs(values[7]) > .001 || Math.abs(values[11]) > .001 ||
        Math.abs(values[15] - 1) > .001 || Math.hypot(values[8], values[9], values[10]) < .0001) return null;
    const depth = Math.abs(values[14]);
    if (depth < .0001) return null;
    // Video is unmirrored. A user's right turn is negative yaw in camera space.
    const yaw = -Math.atan2(values[8], values[10]) * 180 / Math.PI;
    return { yaw, depth };
  }
  class SceneView {
    constructor(zoom = BASE_ZOOM, pan = 0) {
      this.span = window.OhNoImLow?.scene?.explorationWidth || 1; this.set(zoom, pan);
    }
    set(zoom, pan) {
      this.zoom = clamp(Number.isFinite(zoom) ? zoom : BASE_ZOOM, MIN_ZOOM, MAX_ZOOM);
      this.pan = clamp(Number.isFinite(pan) ? pan : 0, -1, 1);
      return this;
    }
    get scaleX() { return this.zoom * this.span; }
    get shiftX() { return -(this.scaleX - 1) * this.pan / 2; }
    worldToScreen(point) {
      return { x: .5 + (point.x - .5) * this.scaleX + this.shiftX,
        y: .5 + (point.y - .5) * this.zoom };
    }
    screenToWorld(point) {
      return { x: .5 + (point.x - .5 - this.shiftX) / this.scaleX,
        y: .5 + (point.y - .5) / this.zoom };
    }
    transformCSS() { return "translateX(" + this.shiftX / this.span * 100 + "%) scale(" + this.zoom + ")"; }
  }
  class HeadMotion {
    constructor() { this.reset(); }
    reset() {
      this.zoom = this.targetZoom = BASE_ZOOM; this.pan = this.targetPan = 0;
      this.lastTickTime = null; this.lastSampleTime = null;
      this.tracked = false; this.calibrated = false; this.calibrationProgress = 0;
      this.neutral = null; this.calibrationSamples = []; this.disarmMouth();
    }
    recalibrate() {
      this.calibrated = false; this.calibrationProgress = 0; this.neutral = null;
      this.calibrationSamples = []; this.targetZoom = this.zoom; this.targetPan = this.pan;
      this.disarmMouth();
    }
    disarmMouth() {
      this.mouthOpen = false; this.mouthArmed = false;
      this.openSince = null; this.closedSince = null;
    }
    loseTracking() {
      this.tracked = false; this.targetZoom = this.zoom; this.targetPan = this.pan;
      if (!this.calibrated) { this.calibrationSamples = []; this.calibrationProgress = 0; }
      this.disarmMouth();
    }
    calibrate(pose, timestamp) {
      if (Math.abs(pose.yaw) > 25) {
        this.calibrationSamples = []; this.calibrationProgress = 0; return;
      }
      const first = this.calibrationSamples[0];
      if (first && (Math.abs(angleDifference(pose.yaw, first.yaw)) > 3 || Math.abs(pose.depth / first.depth - 1) > .05)) {
        this.calibrationSamples = [];
      }
      this.calibrationSamples.push({ ...pose, timestamp });
      const elapsed = timestamp - this.calibrationSamples[0].timestamp;
      this.calibrationProgress = clamp(elapsed / 1000, 0, 1);
      if (elapsed >= 1000 && this.calibrationSamples.length >= 8) {
        this.neutral = { yaw: median(this.calibrationSamples.map(sample => sample.yaw)),
          depth: median(this.calibrationSamples.map(sample => sample.depth)) };
        this.calibrated = true; this.calibrationProgress = 1; this.calibrationSamples = [];
      }
    }
    updateMouth(score, timestamp) {
      if (!Number.isFinite(score) || score < 0 || score > 1) { this.disarmMouth(); return; }
      if (score <= .20) {
        this.openSince = null;
        if (this.closedSince === null) this.closedSince = timestamp;
        if (timestamp - this.closedSince >= 100) { this.mouthOpen = false; this.mouthArmed = true; }
      } else {
        this.closedSince = null;
        if (score >= .35 && this.mouthArmed) {
          if (this.openSince === null) this.openSince = timestamp;
          if (timestamp - this.openSince >= 120) this.mouthOpen = true;
        } else this.openSince = null;
      }
    }
    update(face, timestamp) {
      if (!Number.isFinite(timestamp) || (this.lastSampleTime !== null && timestamp <= this.lastSampleTime)) {
        this.loseTracking(); this.lastSampleTime = null; return this.snapshot();
      }
      if (this.lastSampleTime !== null && timestamp - this.lastSampleTime > LOST_AFTER) this.loseTracking();
      this.lastSampleTime = timestamp;
      const pose = poseOf(face);
      if (!pose) { this.loseTracking(); return this.snapshot(); }
      this.tracked = true;
      if (!this.calibrated) this.calibrate(pose, timestamp);
      if (this.calibrated) {
        const yaw = angleDifference(pose.yaw, this.neutral.yaw);
        this.targetPan = Math.sign(yaw) * clamp((Math.abs(yaw) - 2) / 13, 0, 1);
        const ratio = this.neutral.depth / pose.depth;
        // Subtract the dead zone continuously so its edge does not introduce a jump.
        const adjustedRatio = ratio > 1.03 ? ratio - .03 : ratio < .97 ? ratio + .03 : 1;
        this.targetZoom = clamp(BASE_ZOOM * adjustedRatio, MIN_ZOOM, MAX_ZOOM);
      }
      const jaw = face.blendshapes?.find(shape => shape.categoryName === "jawOpen")?.score;
      this.updateMouth(jaw, timestamp);
      return this.snapshot();
    }
    tick(now) {
      if (!Number.isFinite(now) || (this.lastTickTime !== null && now < this.lastTickTime)) {
        this.loseTracking(); this.lastTickTime = null; return this.snapshot();
      }
      if (this.lastSampleTime === null || now - this.lastSampleTime > LOST_AFTER || now < this.lastSampleTime) this.loseTracking();
      const elapsed = this.lastTickTime === null ? 0 : clamp(now - this.lastTickTime, 0, 100);
      this.lastTickTime = now;
      if (this.tracked && this.calibrated) {
        const alpha = 1 - Math.exp(-elapsed / 100);
        this.zoom += (this.targetZoom - this.zoom) * alpha;
        this.pan += (this.targetPan - this.pan) * alpha;
      }
      return this.snapshot();
    }
    snapshot() {
      return { tracked: this.tracked, calibrated: this.calibrated, calibrationProgress: this.calibrationProgress,
        zoom: this.zoom, pan: this.pan, mouthOpen: this.mouthOpen };
    }
  }
  window.OhNoImLow = window.OhNoImLow || {};
  window.OhNoImLow.HeadMotion = HeadMotion;
  window.OhNoImLow.SceneView = SceneView;
})();
