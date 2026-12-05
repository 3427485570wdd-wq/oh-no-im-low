/* Hand input only: no camera, DOM or game-state dependencies. */
(() => {
  "use strict";
  const clamp = value => Math.max(0, Math.min(1, value));
  const distance = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const vector = (a, b, aspect) => ({ x: (b.x - a.x) * aspect, y: b.y - a.y });
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  function isThumbsUp(points, palm, aspect) {
    const axis = vector(points[0], points[9], aspect), axisLength = Math.hypot(axis.x, axis.y);
    const lower = vector(points[2], points[3], aspect), upper = vector(points[3], points[4], aspect);
    const lowerLength = Math.hypot(lower.x, lower.y), upperLength = Math.hypot(upper.x, upper.y);
    const thumb = vector(points[2], points[4], aspect), thumbLength = Math.hypot(thumb.x, thumb.y);
    // Require a straight, raised thumb; tolerate a modest tilt and either hand.
    if (axisLength < palm * .25 || lowerLength < palm * .15 || upperLength < palm * .15 ||
        thumbLength < palm * .65 || -thumb.y < palm * .55 || -thumb.y / thumbLength < .7 ||
        dot(lower, upper) / (lowerLength * upperLength) < .55 ||
        points[5].y - points[4].y < palm * .2) return false;
    const forward = { x: axis.x / axisLength, y: axis.y / axisLength };
    // In a closed finger, the tip folds back behind its middle joint toward the palm.
    return [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]].every(([base, middle, tip]) =>
      dot(vector(points[tip], points[middle], aspect), forward) > palm * .12 &&
      distance(points[base], points[tip], aspect) < palm * .95);
  }
  class HandGesture {
    constructor() { this.reset(); }
    reset() { this.point = null; this.lastTime = null; this.disarm(); }
    disarm() {
      this.armed = false; this.pinching = false;
      this.thumbSince = null; this.thumbLastTime = null; this.thumbLatched = false;
    }
    update(points, timestamp, aspect = 4 / 3) {
      if (!Number.isFinite(aspect) || aspect <= 0) aspect = 4 / 3;
      if (!Array.isArray(points) || points.length !== 21 ||
          points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
        this.reset(); return { tracked: false, pressed: false, released: false,
          thumbsUp: false, thumbProgress: 0, thumbConfirmed: false };
      }
      const palm = (distance(points[5], points[17], aspect) + distance(points[0], points[9], aspect)) / 2;
      if (palm < .035) { this.reset(); return { tracked: false, pressed: false, released: false,
        thumbsUp: false, thumbProgress: 0, thumbConfirmed: false }; }
      const thumbsUp = isThumbsUp(points, palm, aspect);
      const continuousTime = Number.isFinite(timestamp) && (this.thumbLastTime === null ||
        (timestamp > this.thumbLastTime && timestamp - this.thumbLastTime <= 300));
      if (!continuousTime || !thumbsUp) {
        this.thumbSince = null; this.thumbLatched = false;
      }
      this.thumbLastTime = Number.isFinite(timestamp) ? timestamp : null;
      if (thumbsUp && Number.isFinite(timestamp) && this.thumbSince === null) this.thumbSince = timestamp;
      const thumbProgress = this.thumbSince === null ? 0 : clamp((timestamp - this.thumbSince) / 650);
      const thumbConfirmed = thumbsUp && thumbProgress === 1 && !this.thumbLatched;
      if (thumbConfirmed) this.thumbLatched = true;
      const pinchRatio = distance(points[4], points[8], aspect) / palm;
      const wasPinching = this.pinching;
      if (pinchRatio > .45) { this.pinching = false; this.armed = true; }
      else if (this.armed && pinchRatio < .28) this.pinching = true;
      // Mirror horizontal motion. The central camera area reaches the whole table.
      const target = { x: clamp((1 - points[8].x - .08) / .84), y: clamp((points[8].y - .10) / .80) };
      const dt = this.lastTime === null ? 16 : Math.max(0, Math.min(100, timestamp - this.lastTime));
      const alpha = 1 - Math.exp(-dt / 65);
      this.point = this.point ? { x: this.point.x + alpha * (target.x - this.point.x),
        y: this.point.y + alpha * (target.y - this.point.y) } : target;
      this.lastTime = timestamp;
      return { tracked: true, ...this.point, pinching: this.pinching,
        pressed: !wasPinching && this.pinching, released: wasPinching && !this.pinching,
        ready: this.armed && !this.pinching, thumbsUp, thumbProgress, thumbConfirmed };
    }
  }
  window.OhNoImLow.HandGesture = HandGesture;
})();
