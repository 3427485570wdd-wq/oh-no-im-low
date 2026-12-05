/* One classic Worker shares a captured frame between both local models. */
"use strict";
let handLandmarker = null, faceLandmarker = null, initialized = false, frameNumber = 0;
const root = new URL("../", self.location.href);
const faceState = (state, message) => self.postMessage({ type: "face-state", state, message });
async function loadFace(vision) {
  faceState("loading", "正在准备头部视角与张嘴识别…");
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    faceState("error", "面部模型准备时间较长，可继续用手势和空格操作。");
  }, 20000);
  try {
    const model = await self.Vision.FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: new URL("assets/models/face_landmarker.task", root).href, delegate: "CPU" },
      canvas: new OffscreenCanvas(640, 480), runningMode: "VIDEO", numFaces: 1,
      minFaceDetectionConfidence: .6, minFacePresenceConfidence: .6, minTrackingConfidence: .6,
      outputFacialTransformationMatrixes: true, outputFaceBlendshapes: true
    });
    if (expired) { model.close(); return; }
    faceLandmarker = model;
    faceState("ready", "面部识别已就绪，正视屏幕即可校准。");
  } catch {
    if (!expired) faceState("error", "面部识别暂不可用，可继续用手势和空格操作。");
  } finally { clearTimeout(timer); }
}
self.onmessage = async ({ data }) => {
  if (data.type === "init") {
    if (initialized) return;
    initialized = true;
    try {
      importScripts(new URL("assets/vendor/mediapipe/vision_bundle.js", root).href);
      const vision = await self.Vision.FilesetResolver.forVisionTasks(
        new URL("assets/vendor/mediapipe/wasm", root).href, false);
      handLandmarker = await self.Vision.HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: new URL("assets/models/hand_landmarker.task", root).href, delegate: "CPU" },
        canvas: new OffscreenCanvas(640, 480), runningMode: "VIDEO", numHands: 1,
        minHandDetectionConfidence: .6, minHandPresenceConfidence: .6, minTrackingConfidence: .6
      });
      // Hand readiness and model failure remain independent of face readiness.
      self.postMessage({ type: "ready" });
      void loadFace(vision);
    } catch (error) { self.postMessage({ type: "error", message: String(error.message || error) }); }
  } else if (data.type === "frame") {
    try {
      if (!handLandmarker) throw new Error("Hand model is not ready.");
      const hand = handLandmarker.detectForVideo(data.bitmap, data.timestamp);
      const faceUpdated = Boolean(faceLandmarker) && frameNumber++ % 3 !== 2;
      let face = null;
      if (faceUpdated) {
        try {
          const result = faceLandmarker.detectForVideo(data.bitmap, data.timestamp);
          if (result.faceLandmarks?.[0]) face = {
            landmarks: result.faceLandmarks[0],
            matrix: result.facialTransformationMatrixes?.[0] || null,
            blendshapes: result.faceBlendshapes?.[0]?.categories || []
          };
        } catch {
          try { faceLandmarker.close(); } catch {}
          faceLandmarker = null;
          faceState("error", "面部识别暂时中断，可继续用手势和空格操作。");
        }
      }
      self.postMessage({ type: "result", points: hand.landmarks[0] || null,
        faceUpdated, face, timestamp: data.timestamp, aspect: data.aspect });
    } catch (error) { self.postMessage({ type: "error", message: String(error.message || error) }); }
    finally { data.bitmap?.close(); }
  }
};
