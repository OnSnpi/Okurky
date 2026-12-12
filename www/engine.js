window.Okurky = window.Okurky || {};

window.Okurky.Engine = (function () {
  const Cfg = window.Okurky.Config;

  let state = null;
  let historyStack = [];
  let nextJarUid = 1;

  function createEmptyState() {
    return {
      score: 0,
      air: Cfg.GAME.MAX_AIR,
      isGameOver: false,
      isPaused: false,
      cushion: {
        x: 0.5,
        y: 0.5,
        angle: 0,
        vx: 0.14,
        vy: -0.11,
        rotDir: 1,
        teleportTimer: 0,
        teleportWarn: false
      },
      jars: [],
      variantBag: [],
      chilliCooldown: 7.0
    };
  }

  function cloneState(src) {
    return JSON.parse(JSON.stringify(src));
  }

  function pushHistory() {
    if (!state) return;
    historyStack.push(cloneState(state));
    if (historyStack.length > 15) {
      historyStack.shift();
    }
  }

  function canUndo() {
    return Boolean(state && !state.isGameOver && historyStack.length > 0);
  }

  function undo() {
    if (!canUndo()) return false;
    const prev = historyStack.pop();
    if (!prev) return false;
    prev.isPaused = false;
    state = prev;
    return true;
  }

  function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  // Vyvážený výběr varianty sklenice (každý cyklus 4 sklenic obsahuje všechny 4 dětské varianty)
  function nextVariantFromBag() {
    if (!state.variantBag || state.variantBag.length === 0) {
      const ids = Cfg.JAR_VARIANTS.map(function (v) { return v.id; });
      state.variantBag = shuffleArray(ids);
    }
    const chosenId = state.variantBag.pop();
    return Cfg.JAR_VARIANTS.find(function (v) { return v.id === chosenId; }) || Cfg.JAR_VARIANTS[0];
  }

  function getTargetJarCount(score) {
    if (score < 10) return 4;
    if (score < 28) return 3;
    return 2;
  }

  function getSpeedMultiplier(score) {
    return Math.min(2.25, 1 + score * 0.024);
  }

  function getJarLifetime(score) {
    if (score < Cfg.GAME.TIMER_START_SCORE) return null;
    const extra = Math.max(0, score - Cfg.GAME.TIMER_START_SCORE);
    return Math.max(5.5, 11.0 - extra * 0.06);
  }

  function findFreePosition(extraMarginDist) {
    const margin = 0.14;
    const minJarDist = extraMarginDist || 0.22;
    const minCushionDist = 0.23;

    for (let attempt = 0; attempt < 45; attempt++) {
      const x = margin + Math.random() * (1 - 2 * margin);
      const y = margin + Math.random() * (1 - 2 * margin);

      const dc = Math.hypot(x - state.cushion.x, y - state.cushion.y);
      if (dc < minCushionDist) continue;

      let tooClose = false;
      for (let i = 0; i < state.jars.length; i++) {
        const j = state.jars[i];
        if (Math.hypot(x - j.x, y - j.y) < minJarDist) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        return { x: x, y: y };
      }
    }

    return {
      x: margin + Math.random() * (1 - 2 * margin),
      y: margin + Math.random() * (1 - 2 * margin)
    };
  }

  function spawnJar() {
    const variant = nextVariantFromBag();
    const pos = findFreePosition(0.22);
    const lifetime = getJarLifetime(state.score);

    const jar = {
      uid: nextJarUid++,
      isChilli: false,
      variantId: variant.id,
      pickles: variant.pickles,
      wRatio: variant.wRatio,
      hRatio: variant.hRatio,
      x: pos.x,
      y: pos.y,
      maxLife: lifetime,
      lifeLeft: lifetime,
      justSpawned: true
    };
    state.jars.push(jar);
    return jar;
  }

  function spawnChilliJar() {
    const pos = findFreePosition(0.26);
    const life = 6.5 + Math.random() * 2.5;
    const jar = {
      uid: nextJarUid++,
      isChilli: true,
      variantId: 'chilli',
      pickles: 0,
      wRatio: 1.0,
      hRatio: 1.15,
      x: pos.x,
      y: pos.y,
      maxLife: life,
      lifeLeft: life,
      justSpawned: true
    };
    state.jars.push(jar);
    return jar;
  }

  function getPickleJarCount() {
    let count = 0;
    for (let i = 0; i < state.jars.length; i++) {
      if (!state.jars[i].isChilli) count++;
    }
    return count;
  }

  function hasActiveChilliJar() {
    for (let i = 0; i < state.jars.length; i++) {
      if (state.jars[i].isChilli) return true;
    }
    return false;
  }

  function ensureJarCount() {
    const target = getTargetJarCount(state.score);
    while (getPickleJarCount() < target) {
      spawnJar();
    }
  }

  function startNewGame() {
    historyStack = [];
    state = createEmptyState();

    const angle = Math.random() * Math.PI * 2;
    const speed = Cfg.GAME.BASE_SPEED;
    state.cushion.x = 0.5;
    state.cushion.y = 0.5;
    state.cushion.angle = Math.random() * Math.PI * 2;
    state.cushion.vx = Math.cos(angle) * speed;
    state.cushion.vy = Math.sin(angle) * speed;
    state.cushion.rotDir = Math.random() < 0.5 ? 1 : -1;
    state.cushion.teleportTimer = 5.5;
    state.cushion.teleportWarn = false;

    ensureJarCount();
    return state;
  }

  function setPaused(paused) {
    if (!state || state.isGameOver) return;
    state.isPaused = !!paused;
  }

  function teleportCushion() {
    const pos = findFreePosition();
    state.cushion.x = pos.x;
    state.cushion.y = pos.y;
    state.cushion.angle = Math.random() * Math.PI * 2;
    state.cushion.rotDir *= -1;
    state.cushion.teleportWarn = false;
    state.cushion.teleportTimer = Math.max(3.8, 6.2 - state.score * 0.03);
  }

  function step(dt) {
    if (!state || state.isGameOver || state.isPaused) {
      return { expiredJars: [], teleported: false };
    }

    const clampedDt = Math.min(dt, 0.08);
    const mult = getSpeedMultiplier(state.score);
    const c = state.cushion;

    c.x += c.vx * mult * clampedDt;
    c.y += c.vy * mult * clampedDt;

    const pad = 0.09;
    if (c.x < pad) {
      c.x = pad;
      c.vx = Math.abs(c.vx);
    } else if (c.x > 1 - pad) {
      c.x = 1 - pad;
      c.vx = -Math.abs(c.vx);
    }

    if (c.y < pad) {
      c.y = pad;
      c.vy = Math.abs(c.vy);
    } else if (c.y > 1 - pad) {
      c.y = 1 - pad;
      c.vy = -Math.abs(c.vy);
    }

    c.angle += c.rotDir * Cfg.GAME.BASE_ROT_SPEED * mult * clampedDt;

    let teleported = false;
    if (state.score >= Cfg.GAME.TELEPORT_START_SCORE) {
      c.teleportTimer -= clampedDt;
      c.teleportWarn = c.teleportTimer <= 0.65 && c.teleportTimer > 0;
      if (c.teleportTimer <= 0) {
        teleportCushion();
        teleported = true;
      }
    } else {
      c.teleportWarn = false;
    }

    const expiredPickleJars = [];
    for (let i = state.jars.length - 1; i >= 0; i--) {
      const jar = state.jars[i];
      jar.justSpawned = false;
      if (jar.maxLife !== null && jar.lifeLeft !== null) {
        jar.lifeLeft -= clampedDt;
        if (jar.lifeLeft <= 0) {
          if (jar.isChilli) {
            state.chilliCooldown = 7.5 + Math.random() * 6.5;
          } else {
            expiredPickleJars.push(jar);
          }
          state.jars.splice(i, 1);
        }
      }
    }

    if (expiredPickleJars.length > 0) {
      ensureJarCount();
    }

    // Občasné objevení chilli sklenice ve fázi mizejících sklenic
    if (state.score >= Cfg.GAME.CHILLI_START_SCORE && !hasActiveChilliJar()) {
      if (typeof state.chilliCooldown !== 'number') {
        state.chilliCooldown = 6.0;
      }
      state.chilliCooldown -= clampedDt;
      if (state.chilliCooldown <= 0) {
        spawnChilliJar();
        state.chilliCooldown = 8.0 + Math.random() * 6.0;
      }
    }

    return {
      expiredJars: expiredPickleJars,
      teleported: teleported
    };
  }

  function normalizeAngleDiff(a, b) {
    let diff = a - b;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  function triggerFart(aspectRatio) {
    if (!state || state.isGameOver || state.isPaused) {
      return null;
    }

    const snapshotBeforeShot = cloneState(state);

    const c = state.cushion;
    const ratio = aspectRatio || 0.6;
    const dirX = Math.sin(c.angle);
    const dirY = -Math.cos(c.angle);

    // Zpětný ráz polštářku
    const baseSpeed = Cfg.GAME.BASE_SPEED;
    c.vx = -dirX * baseSpeed * 1.15;
    c.vy = -dirY * baseSpeed * 1.15;
    c.rotDir *= -1;

    const maxConeRad = (Cfg.GAME.BLAST_CONE_DEG * Math.PI) / 180;
    const maxRange = Cfg.GAME.BLAST_RANGE_RATIO;

    let hitIndex = -1;
    let bestDist = Infinity;

    for (let i = 0; i < state.jars.length; i++) {
      const jar = state.jars[i];
      const dx = (jar.x - c.x) * ratio;
      const dy = jar.y - c.y;
      const dist = Math.hypot(dx, dy);

      if (dist > maxRange) continue;

      const angleToJar = Math.atan2(dx, -dy);
      const diff = Math.abs(normalizeAngleDiff(angleToJar, c.angle));

      if (diff <= maxConeRad && dist < bestDist) {
        bestDist = dist;
        hitIndex = i;
      }
    }

    if (hitIndex !== -1) {
      const hitJar = state.jars[hitIndex];
      state.jars.splice(hitIndex, 1);

      if (hitJar.isChilli) {
        // Zásah pálivé chilli sklenice = rozbije se, ale ubere 1 vzduch jako prázdný výstřel
        state.chilliCooldown = 8.0 + Math.random() * 6.5;
        historyStack.push(snapshotBeforeShot);
        if (historyStack.length > 10) {
          historyStack.shift();
        }

        state.air = Math.max(0, state.air - 1);
        if (state.air === 0) {
          state.isGameOver = true;
          state.isPaused = false;
          historyStack = [];
        }

        return {
          hit: false,
          hitChilli: true,
          jar: hitJar,
          gained: 0,
          score: state.score,
          air: state.air,
          isGameOver: state.isGameOver,
          origin: { x: c.x, y: c.y, angle: c.angle }
        };
      }

      // Zásah sklenice s okurkami
      historyStack = [];
      state.score += hitJar.pickles;

      if (state.air < Cfg.GAME.MAX_AIR) {
        state.air += 1;
      }

      ensureJarCount();

      return {
        hit: true,
        hitChilli: false,
        jar: hitJar,
        gained: hitJar.pickles,
        score: state.score,
        air: state.air,
        isGameOver: false,
        origin: { x: c.x, y: c.y, angle: c.angle }
      };
    }

    // Výstřel naprázdno -> uložíme stav před výstřelem pro případné Zpět a ubereme 1 vzduch
    historyStack.push(snapshotBeforeShot);
    if (historyStack.length > 10) {
      historyStack.shift();
    }

    state.air = Math.max(0, state.air - 1);
    if (state.air === 0) {
      state.isGameOver = true;
      state.isPaused = false;
      historyStack = [];
    }

    return {
      hit: false,
      jar: null,
      gained: 0,
      score: state.score,
      air: state.air,
      isGameOver: state.isGameOver,
      origin: { x: c.x, y: c.y, angle: c.angle }
    };
  }

  function serialize() {
    return JSON.stringify({
      version: 2,
      nextJarUid: nextJarUid,
      state: state
    });
  }

  function restoreFromJSON(rawJson) {
    if (!rawJson) return false;
    try {
      const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
      if (!parsed || !parsed.state || typeof parsed.state.score !== 'number') {
        return false;
      }
      state = parsed.state;
      nextJarUid = parsed.nextJarUid || 1;
      historyStack = [];
      return true;
    } catch (e) {
      return false;
    }
  }

  function getState() {
    return state;
  }

  return {
    startNewGame: startNewGame,
    setPaused: setPaused,
    step: step,
    triggerFart: triggerFart,
    canUndo: canUndo,
    undo: undo,
    serialize: serialize,
    restoreFromJSON: restoreFromJSON,
    getState: getState
  };
})();
