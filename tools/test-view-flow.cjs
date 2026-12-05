const assert = require('node:assert/strict');
const { harness } = require('./test-hand-flow.cjs');
function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`); }
function setup(zoom = 1.4, pan = .6) {
  const c = harness(true);
  const layer = id => ({ id, children: [], append(node) {
    if (node.parentElement) node.parentElement.children = node.parentElement.children.filter(child => child !== node);
    this.children.push(node); node.parentElement = this;
  } });
  const foodLayer = layer('food-layer'), heldLayer = layer('drag-layer');
  c.foodLayer = foodLayer; c.$ = id => id === 'drag-layer' ? heldLayer : { style: {} };
  c.stage.getBoundingClientRect = () => ({ left: 25, top: 40, width: 1000, height: 500 });
  const node = { style: {}, classList: { add() {}, remove() {} }, focus() {}, setAttribute() {}, removeAttribute() {},
    hasPointerCapture: () => false, dataset: { foodId: 'F03' } };
  const original = c.window.OhNoImLow.scene.foods.find(food => food.id === 'F03');
  const item = { ...original, node }; foodLayer.append(node); c.items.set(item.id, item); c.view.set(zoom, pan);
  return { c, item, foodLayer, heldLayer };
}
let checks = 0;
function check(name, run) { run(); checks++; console.log('PASS ' + name); }
check('pointer coordinates normalize to the fixed stage regardless of desktop view', () => {
  const { c } = setup(); const point = c.controller.toStage({ clientX: 525, clientY: 290 });
  near(point.x, .5); near(point.y, .5);
});
check('pickup preserves projected location and visual size at every view edge', () => {
  for (const zoom of [1, 1.18, 1.55]) for (const pan of [-1, 0, 1]) {
    const { c, item, heldLayer } = setup(zoom, pan), before = c.view.worldToScreen(item);
    c.controller.beginDrag(item, 'pointer', null, .01, -.02);
    assert.equal(item.node.parentElement, heldLayer);
    near(c.drag.screenX, before.x); near(c.drag.screenY, before.y);
    near(c.drag.screenWidth, item.width * zoom); near(c.drag.screenHeight, item.height * zoom);
    near(parseFloat(item.node.style.left) / 100, before.x); near(parseFloat(item.node.style.width) / 100, item.width * zoom);
  }
});
check('held motion stays in screen space while the desktop continues moving', () => {
  const { c, item } = setup(); const origin = { x: item.x, y: item.y };
  c.controller.beginDrag(item, 'hand'); c.controller.moveDrag(.5, .72);
  c.view.set(1.55, -1);
  near(c.drag.screenX, .5); near(c.drag.screenY, .72);
  near(item.x, origin.x); near(item.y, origin.y);
  near(parseFloat(item.node.style.left) / 100, .5);
});
check('drop uses the latest inverse view and restores world-space dimensions', () => {
  const { c, item, foodLayer } = setup(); c.controller.beginDrag(item, 'hand'); c.controller.moveDrag(.6, .65);
  c.view.set(1.25, -1); const expected = c.view.screenToWorld({ x: .6, y: .65 });
  c.controller.finishDrag(false);
  assert.equal(c.drag, null); assert.equal(item.node.parentElement, foodLayer);
  near(item.x, expected.x); near(item.y, expected.y); near(parseFloat(item.node.style.width) / 100, item.width);
});
check('cancel restores pickup coordinates after the view changes', () => {
  const { c, item } = setup(); const origin = { x: item.x, y: item.y };
  c.controller.beginDrag(item, 'hand'); c.controller.moveDrag(.7, .7); c.view.set(1.55, -1);
  c.controller.finishDrag(true); near(item.x, origin.x); near(item.y, origin.y); assert.equal(c.game.records.length, 0);
});
check('fixed mouth accepts held screen position, never a table position alone', () => {
  const { c, item } = setup(1.55, -1); item.x = .5; item.y = .87;
  assert.equal(c.controller.inMouth(item), false);
  c.controller.beginDrag(item, 'hand'); c.controller.moveDrag(.5, .86);
  assert.equal(c.controller.inMouth(item), true); assert.equal(c.game.records.length, 0);
  c.faceMouthOpen = true; assert.equal(c.controller.tryEat(), true);
  assert.equal(c.game.phase, 'waiting'); assert.equal(c.game.records.length, 1); assert.equal(c.rules.totalCarbs(c.game), 15);
  assert.equal(c.controller.tryEat(), false); assert.equal(c.faceMouthOpen, false); assert.equal(c.head.mouthArmed, false);
});
check('explicit close disarms face input without discarding head calibration', () => {
  const { c } = setup(); c.head.calibrated = true; c.head.mouthArmed = true; c.head.mouthOpen = true;
  c.faceMouthOpen = true; c.spaceHeld = true; c.mouthLatched = true; c.controller.closeMouth();
  assert.equal(c.faceMouthOpen, false); assert.equal(c.spaceHeld, false); assert.equal(c.mouthLatched, false);
  assert.equal(c.head.mouthOpen, false); assert.equal(c.head.mouthArmed, false); assert.equal(c.head.calibrated, true);
});
console.log(`${checks} view-flow checks passed.`);
