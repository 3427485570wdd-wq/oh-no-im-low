const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/head-motion.js'), 'utf8'), context);
const { HeadMotion, SceneView } = context.window.OhNoImLow;
const close = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} differs from ${expected}`);
function face({ yaw = 0, depth = 50, jaw = 0, scale = 1, eyeWidth = .2 } = {}) {
  // Column-major rotation about +Y; negative camera yaw is the user's right turn.
  const radians = -yaw * Math.PI / 180, c = Math.cos(radians) * scale, s = Math.sin(radians) * scale;
  const landmarks = Array.from({ length: 478 }, () => ({ x: .5, y: .5, z: 0 }));
  landmarks[33].x = .5 - eyeWidth / 2; landmarks[263].x = .5 + eyeWidth / 2;
  return { landmarks, matrix: { rows: 4, columns: 4, data: [c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, 2, -3, -depth, 1] },
    blendshapes: [{ categoryName: 'jawOpen', score: jaw }] };
}
function calibrate(head, options = {}, start = 0) {
  for (let time = start; time <= start + 1000; time += 100) { head.update(face(options), time); head.tick(time); }
}
function settle(head, options, start = 1100, duration = 1000) {
  let state;
  for (let time = start; time <= start + duration; time += 50) { head.update(face(options), time); state = head.tick(time); }
  return state;
}
let count = 0;
function check(name, run) { run(); count++; console.log('PASS ' + name); }
check('neutral face calibrates only after a stable second and enough samples', () => {
  const head = new HeadMotion(); head.update(face(), 0); head.update(face(), 200);
  assert.equal(head.calibrated, false); close(head.calibrationProgress, .2);
  for (let t = 300; t <= 1000; t += 100) head.update(face(), t);
  assert.equal(head.calibrated, true); close(head.zoom, 1.18); close(head.pan, 0);
  const sparse = new HeadMotion(); for (let t = 0; t <= 1200; t += 300) sparse.update(face(), t);
  assert.equal(sparse.calibrated, false);
});
check('movement during calibration restarts the stable period', () => {
  const head = new HeadMotion(); head.update(face(), 0); head.update(face(), 200);
  head.update(face({ yaw: 5 }), 400); close(head.calibrationProgress, 0);
  for (let t = 500; t <= 1300; t += 100) head.update(face({ yaw: 5 }), t);
  assert.equal(head.calibrated, false); head.update(face({ yaw: 5 }), 1400);
  assert.equal(head.calibrated, true);
});
check('column-major pose separates right/left turns from depth and ignores eye width', () => {
  const head = new HeadMotion(); calibrate(head);
  const right = settle(head, { yaw: 15, depth: 50, eyeWidth: .1 });
  assert.ok(right.pan > .99); close(right.zoom, 1.18);
  const left = settle(head, { yaw: -15, depth: 50, eyeWidth: .35 }, 2200);
  assert.ok(left.pan < -.99); close(left.zoom, 1.18);
  const scaledRotation = settle(head, { yaw: 15, depth: 50, scale: 2 }, 3300);
  assert.ok(scaledRotation.pan > .99); close(scaledRotation.zoom, 1.18);
});
check('small pose noise stays in the dead zones and distance changes zoom within limits', () => {
  const head = new HeadMotion(); calibrate(head);
  const still = settle(head, { yaw: 1.5, depth: 49 }); close(still.pan, 0); close(still.zoom, 1.18);
  const closeFace = settle(head, { depth: 20 }, 2200); assert.ok(closeFace.zoom > 1.549); assert.ok(closeFace.zoom <= 1.55);
  const farFace = settle(head, { depth: 90 }, 3300); assert.ok(farFace.zoom >= 1); assert.ok(farFace.zoom < 1.001);
});
check('loss and stale samples freeze the current view and close the mouth', () => {
  const head = new HeadMotion(); calibrate(head); settle(head, { yaw: 12, depth: 40 });
  const before = head.tick(2100); head.update(null, 2200); const lost = head.tick(2300);
  assert.equal(lost.tracked, false); close(lost.zoom, before.zoom); close(lost.pan, before.pan);
  head.update(face({ yaw: -15, depth: 60 }), 2400); const resumed = head.tick(2450);
  assert.ok(resumed.pan < lost.pan && resumed.pan > -1);
  const stale = head.tick(2801); assert.equal(stale.tracked, false); assert.equal(stale.mouthOpen, false);
  const frozen = head.tick(2900); close(frozen.zoom, stale.zoom); close(frozen.pan, stale.pan);
});
check('recalibration preserves the view until ready and reset restores the baseline', () => {
  const head = new HeadMotion(); calibrate(head); settle(head, { yaw: 12, depth: 40 });
  const before = head.snapshot(); head.recalibrate(); assert.equal(head.calibrated, false);
  close(head.zoom, before.zoom); close(head.pan, before.pan);
  calibrate(head, { yaw: 10, depth: 40 }, 2200); assert.equal(head.calibrated, true);
  head.reset(); close(head.zoom, 1.18); close(head.pan, 0); assert.equal(head.calibrated, false);
});
check('invalid or row-major matrices cannot calibrate or drive the view', () => {
  for (const corrupt of [f => { f.matrix.data[14] = NaN; }, f => { f.matrix.data[14] = 0; },
    f => { f.matrix.data[11] = f.matrix.data[14]; f.matrix.data[14] = 0; },
    f => { f.matrix.rows = 3; }, f => { f.landmarks = []; }]) {
    const head = new HeadMotion(), sample = face(); corrupt(sample);
    for (let t = 0; t <= 1200; t += 100) head.update(sample, t);
    assert.equal(head.calibrated, false); assert.equal(head.tracked, false); close(head.zoom, 1.18);
  }
});
check('jaw needs a closed baseline, 120ms open hold and 100ms close hold', () => {
  const head = new HeadMotion(); head.update(face({ jaw: .8 }), 0); head.update(face({ jaw: .8 }), 200);
  assert.equal(head.mouthOpen, false);
  head.update(face({ jaw: .2 }), 300); head.update(face({ jaw: .2 }), 400);
  head.update(face({ jaw: .35 }), 500); head.update(face({ jaw: .35 }), 619); assert.equal(head.mouthOpen, false);
  head.update(face({ jaw: .35 }), 620); assert.equal(head.mouthOpen, true);
  head.update(face({ jaw: .27 }), 700); assert.equal(head.mouthOpen, true);
  head.update(face({ jaw: .2 }), 800); head.update(face({ jaw: .2 }), 899); assert.equal(head.mouthOpen, true);
  head.update(face({ jaw: .2 }), 900); assert.equal(head.mouthOpen, false);
});
check('ingestion disarm, loss, frame gaps and time reversal require another closed mouth', () => {
  for (const reset of [h => h.disarmMouth(), h => h.update(null, 500), h => h.update(face({ jaw: .8 }), 800),
    h => h.update(face({ jaw: .8 }), 300), h => h.update(face({ jaw: .8 }), NaN)]) {
    const head = new HeadMotion(); head.update(face(), 0); head.update(face(), 100);
    head.update(face({ jaw: .8 }), 200); head.update(face({ jaw: .8 }), 400); assert.equal(head.mouthOpen, true);
    reset(head); head.update(face({ jaw: .8 }), 900); head.update(face({ jaw: .8 }), 1100);
    assert.equal(head.mouthOpen, false);
    head.update(face(), 1200); head.update(face(), 1300); head.update(face({ jaw: .8 }), 1400);
    head.update(face({ jaw: .8 }), 1520); assert.equal(head.mouthOpen, true);
  }
});
check('scene conversions round-trip and never expose a horizontal edge', () => {
  for (const zoom of [1, 1.18, 1.55]) for (const pan of [-1, -.4, 0, .4, 1]) {
    const view = new SceneView(zoom, pan);
    for (const point of [{ x: 0, y: 0 }, { x: .72, y: .42 }, { x: 1, y: 1 }]) {
      const restored = view.screenToWorld(view.worldToScreen(point)); close(restored.x, point.x); close(restored.y, point.y);
    }
    assert.ok(view.worldToScreen({ x: 0, y: .5 }).x <= 1e-12);
    assert.ok(view.worldToScreen({ x: 1, y: .5 }).x >= 1 - 1e-12);
    if (pan > 0 && zoom > 1) assert.ok(view.worldToScreen({ x: .5, y: .5 }).x < .5);
    assert.match(view.transformCSS(), /^translateX\(.+%\) scale\(.+\)$/);
  }
  const safe = new SceneView(Infinity, NaN); close(safe.zoom, 1.18); close(safe.pan, 0);
  safe.set(9, -9); close(safe.zoom, 1.55); close(safe.pan, -1);
});
console.log(`${count} head-motion checks passed.`);
