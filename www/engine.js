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
        boostMult: 1.0,
        teleportTimer: 0,
        teleportWarn: false
      },
      jars: [],
      rocks: [],
      pickups: [],
      activeBonus: null,
      variantBag: [],
      chilliCooldown: 7.0,
      rockCooldown: 6.0,
      bonusCooldown: 9.0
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
    const minObjDist = extraMarginDist || 0.22;
    const minCushionDist = 0.24;

    for (let attempt = 0; attempt < 55; attempt++) {
      const x = margin + Math.random() * (1 - 2 * margin);
      const y = margin + Math.random() * (1 - 2 * margin);

      if (Math.hypot(x - state.cushion.x, y - state.cushion.y) < minCushionDist) {
        continue;
      }

      let tooClose = false;
      for (let i = 0; i < state.jars.length; i++) {
        if (Math.hypot(x - state.jars[i].x, y - state.jars[i].y) < minObjDist) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      if (state.rocks) {
        for (let i = 0; i < state.rocks.length; i++) {
          if (Math.hypot(x - state.rocks[i].x, y - state.rocks[i].y) < minObjDist) {
            tooClose = true;
            break;
          }
        }
      }
      if (tooClose) continue;

      if (state.pickups) {
        for (let i = 0; i < state.pickups.length; i++) {
          if (Math.hypot(x - state.pickups[i].x, y - state.pickups[i].y) < minObjDist) {
            tooClose = true;
            break;
          }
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

  function spawnRock() {
    const pos = findFreePosition(0.24);
    const isTrampoline = Math.random() < 0.48;
    const life = 11.0 + Math.random() * 3.5;
    state.rocks.push({
      uid: nextJarUid++,
      isTrampoline: isTrampoline,
      x: pos.x,
      y: pos.y,
      maxLife: life,
      lifeLeft: life,
      justBounced: false
    });
  }

  function spawnPickup() {
    const pos = findFreePosition(0.22);
    const hasTempBonus = Boolean(state.activeBonus);
    // Varianta A: pokud už běží dočasný bonus, může padnout jen okamžitá pumpička (+1 vzduch)
    const pool = hasTempBonus
      ? ['air']
      : ['double', 'mega', 'slow', 'air'];
    const type = pool[Math.floor(Math.random() * pool.length)];
    const life = 6.2;

    state.pickups.push({
      uid: nextJarUid++,
      type: type,
      x: pos.x,
      y: pos.y,
      maxLife: life,
      lifeLeft: life
    });
  }

  function collectPickup(uid) {
    if (!state || state.isGameOver || state.isPaused || !state.pickups) {
      return null;
    }
    const idx = state.pickups.findIndex(function (p) { return String(p.uid) === String(uid); });
    if (idx === -1) return null;

    const item = state.pickups[idx];
    state.pickups.splice(idx, 1);

    if (item.type === 'air') {
      state.air = Math.min(Cfg.GAME.MAX_AIR, state.air + 1);
      return { type: 'air', air: state.air };
    }

    if (item.type === 'double') {
      state.activeBonus = { type: 'double', charges: 3, timeLeft: 12.0 };
    } else if (item.type === 'mega') {
      state.activeBonus = { type: 'mega', charges: 3, timeLeft: 12.0 };
    } else if (item.type === 'slow') {
      state.activeBonus = { type: 'slow', charges: null, timeLeft: 8.0 };
    }

    return { type: item.type, activeBonus: state.activeBonus };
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

  function step(dt, aspectRatio) {
    if (!state || state.isGameOver || state.isPaused) {
      return { expiredJars: [], teleported: false, bouncedTrampoline: false };
    }

    const clampedDt = Math.min(dt, 0.08);
    const ratio = aspectRatio || 0.62;
    const isSlowActive = Boolean(state.activeBonus && state.activeBonus.type === 'slow');
    const slowFactor = isSlowActive ? 0.45 : 1.0;

    if (typeof state.cushion.boostMult !== 'number') {
      state.cushion.boostMult = 1.0;
    }
    // Plynulé zklidnění turbo odrazu z trampolíny zpět na 1.0
    if (state.cushion.boostMult > 1.0) {
      state.cushion.boostMult = Math.max(1.0, state.cushion.boostMult - clampedDt * 0.48);
    }

    const mult = getSpeedMultiplier(state.score) * slowFactor * state.cushion.boostMult;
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

    // Odraz polštářku od kamenů a trampolín
    let bouncedTrampoline = false;
    if (!state.rocks) state.rocks = [];
    const hitDist = 0.115;

    for (let i = 0; i < state.rocks.length; i++) {
      const rock = state.rocks[i];
      rock.justBounced = false;
      const dx = (c.x - rock.x) * ratio;
      const dy = c.y - rock.y;
      const dist = Math.hypot(dx, dy);

      if (dist < hitDist && dist > 0.0001) {
        const nx = dx / dist;
        const ny = dy / dist;

        // Vystrčení mimo kolizi
        const overlap = hitDist - dist + 0.004;
        c.x += (nx * overlap) / ratio;
        c.y += ny * overlap;

        // Zrcadlový odraz vektoru rychlosti
        const vxNorm = c.vx * ratio;
        const vyNorm = c.vy;
        const dot = vxNorm * nx + vyNorm * ny;
        if (dot < 0) {
          const refVx = vxNorm - 2 * dot * nx;
          const refVy = vyNorm - 2 * dot * ny;
          c.vx = refVx / ratio;
          c.vy = refVy;
          c.rotDir *= -1;
        }

        if (rock.isTrampoline) {
          c.boostMult = 1.72;
          rock.justBounced = true;
          bouncedTrampoline = true;
        }
      }
    }

    c.angle += c.rotDir * Cfg.GAME.BASE_ROT_SPEED * mult * clampedDt;

    // Teleportace polštářku s dostatečným varováním 1.7 s
    let teleported = false;
    if (state.score >= Cfg.GAME.TELEPORT_START_SCORE) {
      c.teleportTimer -= clampedDt;
      c.teleportWarn = c.teleportTimer <= 1.7 && c.teleportTimer > 0;
      if (c.teleportTimer <= 0) {
        teleportCushion();
        teleported = true;
      }
    } else {
      c.teleportWarn = false;
    }

    // Odpočet času sklenic (při bonusu Zpomalení času se odpočet pozastaví)
    const expiredPickleJars = [];
    for (let i = state.jars.length - 1; i >= 0; i--) {
      const jar = state.jars[i];
      jar.justSpawned = false;
      if (jar.maxLife !== null && jar.lifeLeft !== null && !isSlowActive) {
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

    // Občasné objevení chilli sklenice
    if (state.score >= Cfg.GAME.CHILLI_START_SCORE && !hasActiveChilliJar()) {
      if (typeof state.chilliCooldown !== 'number') state.chilliCooldown = 6.0;
      state.chilliCooldown -= clampedDt;
      if (state.chilliCooldown <= 0) {
        spawnChilliJar();
        state.chilliCooldown = 8.0 + Math.random() * 6.0;
      }
    }

    // Kameny a trampolíny (od 35 okurek, max 2 najednou)
    for (let i = state.rocks.length - 1; i >= 0; i--) {
      state.rocks[i].lifeLeft -= clampedDt;
      if (state.rocks[i].lifeLeft <= 0) {
        state.rocks.splice(i, 1);
      }
    }
    if (state.score >= Cfg.GAME.ROCK_START_SCORE && state.rocks.length < 2) {
      if (typeof state.rockCooldown !== 'number') state.rockCooldown = 5.0;
      state.rockCooldown -= clampedDt;
      if (state.rockCooldown <= 0) {
        spawnRock();
        state.rockCooldown = 7.5 + Math.random() * 5.0;
      }
    }

    // Klikací bonusové předměty na ploše (od 14 okurek, max 1 na ploše)
    if (!state.pickups) state.pickups = [];
    for (let i = state.pickups.length - 1; i >= 0; i--) {
      state.pickups[i].lifeLeft -= clampedDt;
      if (state.pickups[i].lifeLeft <= 0) {
        state.pickups.splice(i, 1);
      }
    }
    if (state.score >= Cfg.GAME.BONUS_START_SCORE && state.pickups.length === 0) {
      if (typeof state.bonusCooldown !== 'number') state.bonusCooldown = 8.0;
      state.bonusCooldown -= clampedDt;
      if (state.bonusCooldown <= 0) {
        spawnPickup();
        state.bonusCooldown = 11.0 + Math.random() * 5.5;
      }
    }

    // Odpočet aktivního bonusu
    if (state.activeBonus) {
      state.activeBonus.timeLeft -= clampedDt;
      if (state.activeBonus.timeLeft <= 0) {
        state.activeBonus = null;
      }
    }

    return {
      expiredJars: expiredPickleJars,
      teleported: teleported,
      bouncedTrampoline: bouncedTrampoline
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

    const isDouble = Boolean(state.activeBonus && state.activeBonus.type === 'double');
    const isMega = Boolean(state.activeBonus && state.activeBonus.type === 'mega');

    const coneDeg = isMega ? Cfg.GAME.BLAST_CONE_DEG * 2.0 : Cfg.GAME.BLAST_CONE_DEG;
    const maxConeRad = (coneDeg * Math.PI) / 180;
    const maxRange = isMega ? 1.25 : Cfg.GAME.BLAST_RANGE_RATIO;

    const blastAngles = isDouble ? [c.angle, c.angle + Math.PI] : [c.angle];
    const hitJars = [];

    for (let aIdx = 0; aIdx < blastAngles.length; aIdx++) {
      const bAngle = blastAngles[aIdx];
      let bestIdx = -1;
      let bestDist = Infinity;

      for (let i = 0; i < state.jars.length; i++) {
        const jar = state.jars[i];
        if (hitJars.indexOf(jar) !== -1) continue;

        const dx = (jar.x - c.x) * ratio;
        const dy = jar.y - c.y;
        const dist = Math.hypot(dx, dy);

        if (dist > maxRange) continue;

        const angleToJar = Math.atan2(dx, -dy);
        const diff = Math.abs(normalizeAngleDiff(angleToJar, bAngle));

        if (diff <= maxConeRad && dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }

      if (bestIdx !== -1) {
        hitJars.push(state.jars[bestIdx]);
      }
    }

    // Spotřebování 1 nabití střeleckého bonusu (Dvojitý výdech / Obří vlna)
    if (state.activeBonus && (isDouble || isMega)) {
      state.activeBonus.charges -= 1;
      if (state.activeBonus.charges <= 0) {
        state.activeBonus = null;
      }
    }

    const originInfo = {
      x: c.x,
      y: c.y,
      angle: c.angle,
      isDouble: isDouble,
      isMega: isMega
    };

    if (hitJars.length > 0) {
      let totalPickles = 0;
      let hitAnyChilli = false;

      for (let i = 0; i < hitJars.length; i++) {
        const hj = hitJars[i];
        const removeIdx = state.jars.indexOf(hj);
        if (removeIdx !== -1) state.jars.splice(removeIdx, 1);

        if (hj.isChilli) {
          hitAnyChilli = true;
          state.chilliCooldown = 8.0 + Math.random() * 6.5;
        } else {
          totalPickles += hj.pickles;
        }
      }

      if (hitAnyChilli) {
        historyStack.push(snapshotBeforeShot);
        if (historyStack.length > 10) historyStack.shift();

        state.air = Math.max(0, state.air - 1);
        if (state.air === 0) {
          state.isGameOver = true;
          state.isPaused = false;
          historyStack = [];
        }
        ensureJarCount();

        return {
          hit: false,
          hitChilli: true,
          jars: hitJars,
          gained: 0,
          score: state.score,
          air: state.air,
          isGameOver: state.isGameOver,
          origin: originInfo
        };
      }

      historyStack = [];
      state.score += totalPickles;
      if (state.air < Cfg.GAME.MAX_AIR) {
        state.air += 1;
      }
      ensureJarCount();

      return {
        hit: true,
        hitChilli: false,
        jars: hitJars,
        gained: totalPickles,
        score: state.score,
        air: state.air,
        isGameOver: false,
        origin: originInfo
      };
    }

    // Výstřel naprázdno -> uložíme stav pro Zpět a ubereme 1 vzduch
    historyStack.push(snapshotBeforeShot);
    if (historyStack.length > 10) historyStack.shift();

    state.air = Math.max(0, state.air - 1);
    if (state.air === 0) {
      state.isGameOver = true;
      state.isPaused = false;
      historyStack = [];
    }

    return {
      hit: false,
      hitChilli: false,
      jars: [],
      gained: 0,
      score: state.score,
      air: state.air,
      isGameOver: state.isGameOver,
      origin: originInfo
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
    collectPickup: collectPickup,
    canUndo: canUndo,
    undo: undo,
    serialize: serialize,
    restoreFromJSON: restoreFromJSON,
    getState: getState
  };
})();
