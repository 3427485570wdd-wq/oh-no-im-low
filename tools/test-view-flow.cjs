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
    near(c.drag.screenWidth, item.width * c.view.scaleX); near(c.drag.screenHeight, item.height * zoom);
    near(parseFloat(item.node.style.left) / 100, before.x); near(parseFloat(item.node.style.width) / 100, item.width * c.view.scaleX);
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
check('side foods require exploration and every food is reachable at every supported zoom', () => {
  const { c } = setup();
  for (const zoom of [1, 1.18, 1.55]) {
    c.view.set(zoom, 0);
    for (const id of ['F03', 'F01', 'F06', 'F07']) {
      const food = c.scene.foods.find(item => item.id === id), point = c.view.worldToScreen(food);
      assert.ok(point.x < 0 || point.x > 1, `${id} must need a side view at ${zoom}`);
    }
    for (const food of c.scene.foods) {
      const pan = Math.max(-1, Math.min(1, (food.x - .5) * c.view.scaleX * 2 / (c.view.scaleX - 1)));
      c.view.set(zoom, pan); const point = c.view.worldToScreen(food);
      assert.ok(point.x - food.width * c.view.scaleX / 2 >= 0);
      assert.ok(point.x + food.width * c.view.scaleX / 2 <= 1);
    }
  }
});
check('a nonfood prop can be picked up and placed, but never eaten or billed', () => {
  const { c, item } = setup(); const prop = c.scene.props[0];
  Object.assign(item, prop); delete item.carbs; delete item.firstResponse;
  c.items.set(item.id, item); c.controller.beginDrag(item, 'hand');
  c.controller.moveDrag(.5, .88); c.faceMouthOpen = true;
  assert.equal(c.controller.tryEat(), false); assert.equal(c.game.records.length, 0);
  c.controller.finishDrag(false); assert.equal(c.drag, null);
  assert.ok(item.y + item.height / 2 <= .74); assert.equal(item.node.parentElement, c.foodLayer);
});
check('untimed practice completes the eating gesture without consuming or advancing time', () => {
  const { c, item } = setup(); c.practice = true; c.step(60);
  assert.equal(c.rules.remainingSearchSeconds(c.game), 45);
  c.controller.beginDrag(item, 'hand'); c.faceMouthOpen = true; c.controller.moveDrag(.5, .87);
  assert.equal(c.game.records.length, 0); assert.equal(c.game.consumed.length, 0);
  assert.equal(c.game.phase, 'search'); assert.equal(c.drag, null); assert.equal(c.faceMouthOpen, false);
});
check('cancelling a prop pickup restores its exact original position even near the back edge', () => {
  const { c, item } = setup(); Object.assign(item, c.scene.props.find(prop => prop.id === 'P10'));
  const original = { x: item.x, y: item.y }; c.items.set(item.id, item);
  c.controller.beginDrag(item, 'hand'); c.controller.moveDrag(.5, .65); c.controller.finishDrag(true);
  near(item.x, original.x); near(item.y, original.y);
});
console.log(`${checks} view-flow checks passed.`);
