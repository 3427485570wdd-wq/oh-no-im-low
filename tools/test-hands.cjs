const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const context = vm.createContext({ window: { OhNoImLow: {} } });
vm.runInContext(fs.readFileSync(path.join(root, 'src/hand-gesture.js'), 'utf8'), context);
const Gesture = context.window.OhNoImLow.HandGesture;
function hand(ratio = .8, x = .4, y = .25) {
  const points = Array.from({ length: 21 }, () => ({ x: .5, y: .5, z: 0 }));
  points[0] = { x: .5, y: .75 }; points[5] = { x: .42, y: .52 };
  points[17] = { x: .64, y: .52 }; points[9] = { x: .53, y: .45 }; points[8] = { x, y };
  const palm = (Math.hypot((.42 - .64) * 4 / 3, 0) + Math.hypot((.5 - .53) * 4 / 3, .75 - .45)) / 2;
  points[4] = { x: x + ratio * palm / (4 / 3), y };
  return points;
}
function thumbsUpHand() {
  return [
    [.51,.82], [.4,.63], [.34,.47], [.32,.32], [.32,.15],
    [.43,.52], [.40,.41], [.39,.53], [.42,.61],
    [.50,.50], [.49,.38], [.48,.55], [.50,.64],
    [.57,.53], [.58,.42], [.57,.57], [.56,.66],
    [.63,.58], [.65,.49], [.63,.61], [.61,.68]
  ].map(([x,y]) => ({ x, y, z: 0 }));
}
function openHand() {
  const points = thumbsUpHand();
  for (const [base, middle, tip] of [[5,6,8],[9,10,12],[13,14,16],[17,18,20]]) {
    points[middle] = { x: points[base].x, y: points[base].y - .14 };
    points[tip] = { x: points[base].x, y: points[base].y - .35 };
  }
  return points;
}
function holdThumb(g, start, end, points = thumbsUpHand()) {
  let sample;
  for (let time = start; time < end; time += 100) sample = g.update(points, time);
  return g.update(points, end);
}
let count = 0;
function check(name, run) { run(); count++; console.log('PASS ' + name); }
check('a closed hand at entry cannot grab until fingers first open', () => {
  const g = new Gesture(); assert.equal(g.update(hand(.1), 0).pressed, false);
  assert.equal(g.update(hand(.1), 100).pressed, false);
  assert.equal(g.update(hand(.8), 200).ready, true);
  assert.equal(g.update(hand(.1), 300).pressed, true);
});
check('pinch uses hysteresis and emits each grab/release just once', () => {
  const g = new Gesture(); g.update(hand(.8), 0);
  assert.equal(g.update(hand(.1), 100).pressed, true);
  const middle = g.update(hand(.35), 200); assert.equal(middle.pinching, true); assert.equal(middle.pressed, false);
  assert.equal(g.update(hand(.1), 300).pressed, false);
  assert.equal(g.update(hand(.6), 400).released, true);
  assert.equal(g.update(hand(.8), 500).released, false);
});
check('tracking loss cancels pinch and requires an open hand on return', () => {
  const g = new Gesture(); g.update(hand(.8), 0); g.update(hand(.1), 100);
  assert.equal(g.update(null, 200).tracked, false);
  assert.equal(g.update(hand(.1), 300).pressed, false);
  g.update(hand(.8), 400); assert.equal(g.update(hand(.1), 500).pressed, true);
});
check('pause disarms a held pinch', () => {
  const g = new Gesture(); g.update(hand(.8), 0); g.update(hand(.1), 100); g.disarm();
  assert.equal(g.update(hand(.1), 200).pressed, false); assert.equal(g.update(hand(.1), 200).pinching, false);
});
check('cursor is mirrored, bounded and smoothed', () => {
  const left = new Gesture().update(hand(.8, .2), 0), right = new Gesture().update(hand(.8, .8), 0);
  assert.ok(left.x > right.x);
  const g = new Gesture(), first = g.update(hand(.8, .8), 0), next = g.update(hand(.8, .2), 16);
  assert.ok(next.x > first.x && next.x < left.x);
  const edge = new Gesture().update(hand(.8, -.2, 1.2), 0);
  assert.equal(edge.x, 1); assert.equal(edge.y, 1);
});
check('pinch ratio is stable across hand size; malformed hands are rejected', () => {
  const g = new Gesture(); const scaled = points => points.map(p => ({ x: .5 + (p.x - .5) * .6, y: .5 + (p.y - .5) * .6 }));
  g.update(scaled(hand(.8)), 0); assert.equal(g.update(scaled(hand(.1)), 100).pressed, true);
  assert.equal(g.update([], 200).tracked, false);
  const invalid = hand(); invalid[8].x = NaN; assert.equal(g.update(invalid, 300).tracked, false);
});
check('thumbs up accepts either hand, different sizes and a modest tilt', () => {
  const points = thumbsUpHand();
  const variants = [points, points.map(p => ({ ...p, x: 1-p.x })),
    points.map(p => ({ ...p, x: .5+(p.x-.5)*.6, y: .5+(p.y-.5)*.6 }))];
  for (const angle of [-.3,.3]) variants.push(points.map(p => ({
    x: .5 + ((p.x-.5)*4/3*Math.cos(angle)-(p.y-.5)*Math.sin(angle))/(4/3),
    y: .5 + (p.x-.5)*4/3*Math.sin(angle)+(p.y-.5)*Math.cos(angle)
  })));
  for (const variant of variants) assert.equal(new Gesture().update(variant, 0).thumbsUp, true);
});
check('open palm, pinch, fist, pointing and downward/sideways thumb do not start', () => {
  const fist = thumbsUpHand(); fist[3] = { x:.41,y:.56 }; fist[4] = { x:.49,y:.57 };
  const pointing = thumbsUpHand(); pointing[8] = { x:.42,y:.23 };
  const down = thumbsUpHand().map(p => ({ ...p, y:1-p.y }));
  const sideways = thumbsUpHand().map(p => ({ x:.5-(p.y-.5)/(4/3), y:.5+(p.x-.5)*4/3 }));
  for (const points of [openHand(), hand(.1), fist, pointing, down, sideways]) {
    const g = new Gesture(); assert.equal(holdThumb(g, 0, 1000, points).thumbsUp, false);
    assert.equal(g.update(points, 1100).thumbConfirmed, false);
  }
});
check('thumb must remain raised for 650ms and confirms only once until lowered', () => {
  const g = new Gesture();
  assert.equal(g.update(thumbsUpHand(), 0).thumbProgress, 0);
  const partial = g.update(thumbsUpHand(), 200); assert.ok(partial.thumbProgress > 0 && partial.thumbProgress < 1);
  g.update(thumbsUpHand(), 400); assert.equal(g.update(thumbsUpHand(), 600).thumbConfirmed, false);
  assert.equal(g.update(thumbsUpHand(), 650).thumbConfirmed, true);
  assert.equal(g.update(thumbsUpHand(), 750).thumbConfirmed, false);
  g.update(openHand(), 850); assert.equal(g.update(thumbsUpHand(), 950).thumbProgress, 0);
  assert.equal(holdThumb(g, 1050, 1600).thumbConfirmed, true);
});
check('loss, pause disarm and malformed points clear the thumb hold', () => {
  for (const reset of [g => g.update(null, 350), g => g.disarm(), g => g.reset(), g => g.update([], 350)]) {
    const g = new Gesture(); holdThumb(g, 0, 300); reset(g);
    assert.equal(g.update(thumbsUpHand(), 400).thumbProgress, 0);
    assert.equal(g.update(thumbsUpHand(), 600).thumbConfirmed, false);
    g.update(thumbsUpHand(), 800); g.update(thumbsUpHand(), 1000);
    assert.equal(g.update(thumbsUpHand(), 1050).thumbConfirmed, true);
  }
});
check('long frame gaps and reversed/repeated/invalid timestamps restart the thumb hold', () => {
  for (const time of [700,100,200,NaN]) {
    const g = new Gesture(); g.update(thumbsUpHand(), 0); g.update(thumbsUpHand(), 200);
    assert.equal(g.update(thumbsUpHand(), time).thumbProgress, 0);
    const next = Number.isFinite(time) ? time+100 : 300;
    const sample = g.update(thumbsUpHand(), next);
    assert.ok(sample.thumbProgress < 1); assert.equal(sample.thumbConfirmed, false);
  }
});
check('local runtime and model hashes match the recorded downloads', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'assets/vendor/mediapipe/manifest.json'), 'utf8'));
  for (const [file, expected] of Object.entries(manifest.files)) {
    const bytes = fs.readFileSync(path.join(root, file));
    assert.equal(bytes.length, expected.bytes); assert.ok(bytes.length < 25 * 1024 * 1024);
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), expected.sha256);
  }
});
async function cameraChecks() {
  let resolveMedia, stopped = 0, lastStatus;
  const video = { pause() {}, play: async () => {}, srcObject: null };
  const window = { OhNoImLow: {}, isSecureContext: true, Worker: function () {}, OffscreenCanvas: function () {}, createImageBitmap() {} };
  const environment = vm.createContext({ window, location: { protocol: 'https:' },
    navigator: { mediaDevices: { getUserMedia: () => new Promise(resolve => { resolveMedia = resolve; }) } },
    cancelAnimationFrame() {}, clearInterval, clearTimeout, setTimeout, performance });
  vm.runInContext(fs.readFileSync(path.join(root, 'src/hand-camera.js'), 'utf8'), environment);
  const camera = new window.OhNoImLow.HandCamera(video, () => {}, (state, text) => { lastStatus = [state, text]; });
  const pending = camera.start(); camera.stop();
  resolveMedia({ getTracks: () => [{ stop() { stopped++; } }] }); await pending;
  assert.equal(stopped, 1); assert.equal(video.srcObject, null); assert.equal(camera.running, false);
  console.log('PASS stopping during permission acquisition releases a late stream'); count++;
  environment.navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error('denied'), { name: 'NotAllowedError' }); };
  await camera.start(); assert.equal(lastStatus[0], 'error'); assert.match(lastStatus[1], /权限/);
  assert.equal(camera.stream, null); assert.equal(camera.running, false);
  console.log('PASS permission refusal leaves mouse fallback available without a live stream'); count++;
  console.log(`${count} hand/camera checks passed.`);
}
cameraChecks().catch(error => { console.error(error); process.exitCode = 1; });
