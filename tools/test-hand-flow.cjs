const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

// Execute the production controller functions, with only their DOM edges stubbed.
function controllerFunction(name, next) {
  const start = app.indexOf(`  function ${name}(`);
  const end = app.indexOf(`\n  function ${next}(`, start);
  assert.ok(start >= 0 && end > start, `Cannot locate controller function ${name}`);
  return app.slice(start, end);
}
const definitions = ['suspended', 'active', 'mouthOpen'].map(name => {
  const line = app.split('\n').find(value => value.trimStart().startsWith(`const ${name} =`));
  assert.ok(line, `Cannot locate ${name}`); return line;
}).join('\n');
const functions = controllerFunction('onHandSample', 'stopHandMode')
  + controllerFunction('closePanel', 'returnFromPanel') + controllerFunction('frame', 'fitStage')
  + controllerFunction('applyView', 'onCameraState');
function harness(productionDrag = false) {
  const cursor = { style: {}, classList: { toggle() {} } };
  const context = vm.createContext({
    window: { OhNoImLow: {} }, now: 0,
    document: { hidden: false, hasFocus: () => true },
    stage: { dataset: { entry: 'ready' }, focus() {} },
    dialog: { open: false, close() { this.open = false; } },
    recordButton: { focus() {} }, toast: { hidden: true },
    practice: false, mousePan: 0, mouseZoom: 1.18, scene: null, inputMode: 'hand', handTracked: false, lastHand: null, effectTime:0, effectStrength:.4, cursorHistory:[],
    faceMouthOpen: false, spaceHeld: false, mouthLatched: false, headState: null, lastViewTransform: '',
    cameraState: 'searching', cameraMessage: '', panel: null, panelBack: null,
    hoveredFood: null, drag: null, feedbackLeft: 0, last: 0,
    foodLayer: { children: [] }, items: new Map(), opened: [], cancelled: [], started: 0,
    $: () => cursor, updateCameraUI() {}, clearHandHover() {}, closeMouth() {},
    feedback() {}, render() {}, renderMouth() {}, say() {}, requestAnimationFrame() {},
    beginDrag() { throw new Error('Unexpected grab'); },
    moveDrag() { throw new Error('Unexpected held-food movement'); }
  });
  context.performance = { now: () => context.now };
  context.openPanel = type => { context.opened.push(type); context.panel = type; context.dialog.open = true; };
  context.finishDrag = cancelled => { context.cancelled.push(cancelled); context.drag = null; };
  context.startWithHand = () => { context.started++; };
  for (const file of ['scene-data.js', 'game-rules.js', 'hand-gesture.js', 'head-motion.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, 'src', file), 'utf8'), context);
  }
  context.rules = context.window.OhNoImLow.rules;
  context.scene = context.window.OhNoImLow.scene;
  context.game = context.rules.create(); context.rules.start(context.game);
  context.gesture = new context.window.OhNoImLow.HandGesture();
  context.head = new context.window.OhNoImLow.HeadMotion();
  context.view = new context.window.OhNoImLow.SceneView();
  const dragFunctions = productionDrag ? app.slice(app.indexOf('  function place('), app.indexOf('  for (const food of [...scene.foods, ...scene.props])'))
    + controllerFunction('toStage', 'renderMouth') : '';
  vm.runInContext(definitions + '\n' + functions + '\n' + dragFunctions
    + '\nglobalThis.controller = { onHandSample, closePanel, frame, suspended, applyView'
    + (productionDrag ? ', toStage, beginDrag, moveDrag, finishDrag, inMouth, tryEat, closeMouth, place' : '') + ' };', context);
  context.step = seconds => { context.now += seconds * 1000; context.controller.frame(context.now); };
  return context;
}
function hand(ratio = .8) {
  const points = Array.from({ length: 21 }, () => ({ x: .5, y: .5 }));
  points[0] = { x: .5, y: .75 }; points[5] = { x: .42, y: .52 };
  points[17] = { x: .64, y: .52 }; points[9] = { x: .53, y: .45 };
  points[8] = { x: .4, y: .25 };
  const palm = (Math.hypot((.42 - .64) * 4 / 3, 0) + Math.hypot((.5 - .53) * 4 / 3, .3)) / 2;
  points[4] = { x: .4 + ratio * palm / (4 / 3), y: .25 }; return points;
}
module.exports = { harness, hand };
if (require.main === module) {
let checks = 0;
function check(name, run) { run(); checks++; console.log('PASS ' + name); }
check('hand absence keeps search running without opening camera settings', () => {
  const c = harness(); c.controller.onHandSample(null, 0, 4 / 3); c.step(1);
  assert.equal(c.controller.suspended(), false); assert.equal(c.rules.remainingSearchSeconds(c.game), 44);
  assert.equal(c.dialog.open, false); assert.equal(c.opened.length, 0);
});
check('after intake the full wait and recovery finish with no hand present', () => {
  const c = harness(); c.rules.eat(c.game, 'F03'); c.controller.onHandSample(null, 0, 4 / 3);
  c.step(1); assert.equal(c.game.waitElapsed, 1); assert.equal(c.dialog.open, false);
  c.step(c.rules.config.waitSeconds-1);assert.equal(c.game.phase,'search');assert.equal(c.opened.length,0);
  c.rules.eat(c.game,'F06');c.step(c.rules.config.waitSeconds);assert.equal(c.game.phase,'recovered');
  assert.deepEqual(Array.from(c.opened), ['ending']); assert.equal(c.game.records.length, 2);
});
check('a small portion returns to search and continues ticking with no hand', () => {
  const c = harness(); c.rules.eat(c.game, 'F02'); c.controller.onHandSample(null, 0, 4 / 3);
  c.step(c.rules.config.waitSeconds); assert.equal(c.game.phase, 'search'); const remaining = c.rules.remainingSearchSeconds(c.game);
  c.step(1); assert.equal(c.rules.remainingSearchSeconds(c.game), remaining - 1); assert.equal(c.opened.length, 0);
});
check('hand absence does not stop the decline or final fade', () => {
  const c = harness(); c.controller.onHandSample(null, 0, 4 / 3); c.step(60);
  assert.equal(c.game.phase, 'fading'); c.step(2); assert.equal(c.game.phase, 'gameover');
  assert.deepEqual(Array.from(c.opened), ['ending']);
});
check('returning hand neither resets elapsed time nor requests another start', () => {
  const c = harness(); c.controller.onHandSample(null, 0, 4 / 3); c.step(1); c.now = 1500;
  c.controller.onHandSample(hand(), c.now, 4 / 3);
  assert.equal(c.last, 1000); assert.equal(c.handTracked, true); assert.equal(c.started, 0);
  c.step(.5); assert.equal(c.rules.remainingSearchSeconds(c.game), 43); assert.equal(c.opened.length, 0);
});
check('records and manual pause still freeze time and can close without a hand', () => {
  for (const panel of ['records', 'pause']) {
    const c = harness(); c.openPanel(panel); c.step(10);
    assert.equal(c.rules.remainingSearchSeconds(c.game), 45);
    c.controller.closePanel(); assert.equal(c.dialog.open, false); assert.equal(c.panel, null);
    assert.equal(c.opened.includes('camera'), false); c.step(1);
    assert.equal(c.rules.remainingSearchSeconds(c.game), 44);
  }
});
check('backgrounding and the entrance still suspend the game', () => {
  for (const suspend of [c => { c.document.hidden = true; }, c => { c.stage.dataset.entry = 'revealing'; }]) {
    const c = harness(); suspend(c); c.step(10);
    assert.equal(c.rules.remainingSearchSeconds(c.game), 45);
  }
});
check('tracking loss cancels a hand drag without eating or stopping the game', () => {
  const c = harness(); c.controller.onHandSample(hand(), 0, 4 / 3);
  c.gesture.update(hand(.1), 100); c.drag = { kind: 'hand', id: 'F03' };
  c.controller.onHandSample(null, 200, 4 / 3);
  assert.equal(c.drag, null); assert.deepEqual(Array.from(c.cancelled), [true]);
  assert.equal(c.game.records.length, 0); assert.equal(c.game.phase, 'search');
  c.controller.onHandSample(hand(.1), 300, 4 / 3);
  assert.equal(c.lastHand.pressed, false); assert.equal(c.lastHand.pinching, false);
  c.step(1); assert.equal(c.rules.remainingSearchSeconds(c.game), 44); assert.equal(c.opened.length, 0);
});
console.log(`${checks} hand-flow checks passed.`);
}
