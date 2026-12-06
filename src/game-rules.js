/* Adjustable game fiction. Never use these values for real treatment decisions. */
(() => {
  "use strict";
  const app = window.OhNoImLow;
  const settings = { initial: 3.4, recovery: 4, danger: 3, failure: 2.5,
    initialSearchSeconds: 30, searchDrop: .1, waitSeconds: 4, waitDrop: .1,
    responsePerCarb: .06, fadeSeconds: 2 };
  const config = Object.freeze({ ...settings, searchStepSeconds: settings.initialSearchSeconds
    / Math.round((settings.initial - settings.failure) / settings.searchDrop) });
  const round = value => Math.round((value + Number.EPSILON) * 10) / 10;
  const create = () => ({ phase: "intro", level: config.initial, searchElapsed: 0,
    waitElapsed: 0, fadeElapsed: 0, pending: null, deferredCarbs: 0, records: [], consumed: [] });
  const start = game => { if (game.phase === "intro") game.phase = "search"; };
  const eat = (game, id) => {
    const food = app.scene.foods.find(item => item.id === id);
    if (game.phase !== "search" || !food || game.consumed.includes(id)) return false;
    const carbs = food.carbs * food.firstResponse + game.deferredCarbs;
    game.pending = { from: game.level, symptomFrom: symptomLevel(game),
      to: round(game.level + carbs * config.responsePerCarb - config.waitDrop), foodId: id };
    game.deferredCarbs = food.carbs * (1 - food.firstResponse);
    game.consumed.push(id);
    game.records.push({ id, name: food.name, asset: food.asset, portion: food.portion, carbs: food.carbs });
    game.waitElapsed = 0; game.phase = "waiting";
    return true;
  };
  const tick = (game, seconds, suspended = false) => {
    if (suspended || !Number.isFinite(seconds) || seconds <= 0) return;
    if (game.phase === "search") {
      game.searchElapsed += seconds;
      const steps = Math.floor((game.searchElapsed + 1e-9) / config.searchStepSeconds);
      if (steps) {
        game.level = round(game.level - steps * config.searchDrop);
        game.searchElapsed = Math.max(0, game.searchElapsed - steps * config.searchStepSeconds);
      }
      if (game.level <= config.failure) game.phase = "fading";
    } else if (game.phase === "waiting") {
      game.waitElapsed = Math.min(config.waitSeconds, game.waitElapsed + seconds);
      if (game.waitElapsed >= config.waitSeconds) {
        game.level = game.pending.to;
        game.phase = game.level >= config.recovery ? "recovered"
          : game.level <= config.failure ? "fading" : "search";
      }
    } else if (game.phase === "fading") {
      game.fadeElapsed = Math.min(config.fadeSeconds, game.fadeElapsed + seconds);
      if (game.fadeElapsed >= config.fadeSeconds) game.phase = "gameover";
    }
  };
  // The status bar uses the same continuous value as the visual symptoms;
  // food responses and outcome decisions retain their existing settlement rules.
  const displayLevel = game => symptomLevel(game);
  // Presentation follows the unfinished search interval without changing V0.4's
  // discrete intake/settlement rules. Preserve this visual value on pickup/eating.
  const symptomLevel = game => game.phase === "search"
    ? game.level - config.searchDrop * game.searchElapsed / config.searchStepSeconds
    : game.phase === "waiting"
      ? game.pending.symptomFrom + (game.pending.to - config.searchDrop * game.searchElapsed / config.searchStepSeconds - game.pending.symptomFrom) * Math.min(1, game.waitElapsed / config.waitSeconds)
      : game.level;
  const symptomStrength = game => game.phase === "intro" || game.phase === "recovered" ? 0
    : Math.max(0, Math.min(1, (config.initial - symptomLevel(game)) / (config.initial - config.failure)));
  const ratio = level => Math.max(0, Math.min(1, (level - config.failure) / (config.recovery - config.failure)));
  // Countdown reflects the existing search decay, including the unfinished interval.
  // Waiting freezes it; only a completed food response changes the remaining budget.
  const remainingSearchSeconds = game => {
    if (game.phase === "recovered") return null;
    if (["fading", "gameover"].includes(game.phase)) return 0;
    const steps = Math.max(0, Math.ceil((game.level - config.failure) / config.searchDrop - 1e-9));
    return Math.max(0, Math.ceil(steps * config.searchStepSeconds - game.searchElapsed - 1e-9));
  };
  const totalCarbs = game => round(game.records.reduce((sum, row) => sum + row.carbs, 0));
  app.rules = Object.freeze({ config, create, start, eat, tick, displayLevel, ratio, totalCarbs, remainingSearchSeconds, symptomStrength });
})();
