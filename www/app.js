window.Okurky = window.Okurky || {};

window.Okurky.App = (function () {
  const Cfg = window.Okurky.Config;
  const Engine = window.Okurky.Engine;

  let settings = {
    sound: true,
    haptics: true,
    lang: 'cs',
    royalMode: false
  };

  let stats = {
    bestScore: 0,
    royalUnlocked: false
  };

  let audioCtx = null;
  let noiseBuffer = null;
  let rafId = null;
  let lastFrameTime = 0;
  let saveDebounceTimer = null;

  const dom = {};

  // --- DVOJITÉ PERZISTENTNÍ ÚLOŽIŠTĚ (@capacitor/preferences + localStorage) ---
  async function storageWrite(key, value) {
    const strVal = typeof value === 'string' ? value : JSON.stringify(value);
    try {
      localStorage.setItem(key, strVal);
    } catch (e) {}

    try {
      if (
        window.Capacitor &&
        window.Capacitor.Plugins &&
        window.Capacitor.Plugins.Preferences
      ) {
        await window.Capacitor.Plugins.Preferences.set({ key: key, value: strVal });
      }
    } catch (e) {}
  }

  async function storageRead(key) {
    try {
      if (
        window.Capacitor &&
        window.Capacitor.Plugins &&
        window.Capacitor.Plugins.Preferences
      ) {
        const res = await window.Capacitor.Plugins.Preferences.get({ key: key });
        if (res && res.value !== null && res.value !== undefined) {
          return res.value;
        }
      }
    } catch (e) {}

    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function scheduleStateSave() {
    if (saveDebounceTimer) return;
    saveDebounceTimer = setTimeout(function () {
      saveDebounceTimer = null;
      storageWrite(Cfg.STORAGE_KEYS.STATE, Engine.serialize());
    }, 350);
  }

  function saveStateNow() {
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    storageWrite(Cfg.STORAGE_KEYS.STATE, Engine.serialize());
  }

  function saveStats() {
    storageWrite(Cfg.STORAGE_KEYS.STATS, stats);
  }

  function saveSettings() {
    storageWrite(Cfg.STORAGE_KEYS.SETTINGS, settings);
  }

  // --- HMATOVÁ ODEZVA ---
  async function triggerHaptic(type) {
    if (!settings.haptics) return;
    try {
      if (
        window.Capacitor &&
        window.Capacitor.Plugins &&
        window.Capacitor.Plugins.Haptics
      ) {
        const Haptics = window.Capacitor.Plugins.Haptics;
        if (type === 'heavy') {
          await Haptics.impact({ style: 'HEAVY' });
        } else if (type === 'error') {
          await Haptics.notification({ type: 'ERROR' });
        } else {
          await Haptics.impact({ style: 'MEDIUM' });
        }
        return;
      }
    } catch (e) {}

    if (navigator.vibrate) {
      if (type === 'heavy') navigator.vibrate([35, 30, 50]);
      else if (type === 'error') navigator.vibrate([60, 40, 60]);
      else navigator.vibrate(25);
    }
  }

  // --- ORGANICKÝ WEB AUDIO SYNTETIZÁTOR (0 externích MP3) ---
  function ensureAudioContext() {
    if (!settings.sound) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function () {});
    }
    if (audioCtx && !noiseBuffer) {
      const sampleRate = audioCtx.sampleRate;
      const length = sampleRate * 1.5;
      noiseBuffer = audioCtx.createBuffer(1, length, sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return audioCtx;
  }

  // Organický zvuk prdnutí s mikro-variacemi (bez kulometného efektu)
  function playFartSound(isHit) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const jitter = 0.85 + Math.random() * 0.34;
    const duration = (isHit ? 0.24 : 0.32) * (0.9 + Math.random() * 0.25);
    const attack = 0.008 + Math.random() * 0.007;
    const volScale = 0.85 + Math.random() * 0.3;

    // 1. Základní bublavý tón (pilovitý oscilátor s klesající i vlnitou frekvencí)
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    const startFreq = (isHit ? 145 : 118) * jitter;
    const endFreq = (isHit ? 68 : 48) * jitter;

    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(32, endFreq), now + duration);

    // Vibrace membrány polštářku (LFO)
    lfo.type = 'triangle';
    lfo.frequency.setValueAtTime(26 + Math.random() * 14, now);
    lfoGain.gain.setValueAtTime(22 * jitter, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340 * jitter, now);
    filter.Q.setValueAtTime(2.6 + Math.random() * 1.2, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32 * volScale, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + duration + 0.02);
    lfo.stop(now + duration + 0.02);

    // 2. Vzduchový sykot přes sdílený buffer bílého šumu
    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'bandpass';
      nFilter.frequency.setValueAtTime(1450 * (0.8 + Math.random() * 0.4), now);
      nFilter.Q.setValueAtTime(1.4, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.16 * volScale, now + attack);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + duration * 0.9);

      noise.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(ctx.destination);

      const offset = Math.random() * 0.8;
      noise.start(now, offset, duration);
    }
  }

  // Cinknutí a rozbití sklenice okurek
  function playGlassSmashSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const basePitches = [1320, 1760, 2280, 2940];

    basePitches.forEach(function (freq, idx) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const delay = idx * 0.018 + Math.random() * 0.012;
      const dur = 0.09 + Math.random() * 0.06;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * (0.92 + Math.random() * 0.16), now + delay);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, now + delay + dur);

      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.linearRampToValueAtTime(0.14, now + delay + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.01);
    });
  }

  function playFanfareSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach(function (n, i) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + i * 0.09;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  // --- LOKALIZACE ---
  function t(key, vars) {
    const dict = Cfg.I18N[settings.lang] || Cfg.I18N.cs;
    let str = dict[key] || Cfg.I18N.cs[key] || key;
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        str = str.replace('{' + k + '}', vars[k]);
      });
    }
    return str;
  }

  function applyTranslations() {
    document.documentElement.lang = settings.lang;
    const nodes = document.querySelectorAll('[data-i18n]');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const key = el.getAttribute('data-i18n');
      el.textContent = t(key);
    }
    updatePauseButtonUI();
    updateRoyalSettingsUI();
  }

  function setStatus(text, tone) {
    dom.statusBar.textContent = text;
    dom.statusBar.className = 'status-bar' + (tone ? ' ' + tone : '');
  }

  // --- VYKRESLENÍ 4 VARIANT SKLENIC DLE KRESBY DĚTÍ ---
  function buildJarSvgMarkup(variantId) {
    if (variantId === 'wide3') {
      // Širší nízká sklenice se 3 tenčími okurkami a víčkem s očkem
      return (
        '<svg class="jar-svg" viewBox="0 0 120 110">' +
        '  <rect class="jar-glass-fill" x="14" y="24" width="92" height="78" rx="14" stroke-width="5"/>' +
        '  <rect x="20" y="34" width="80" height="62" rx="10" fill="#bef264" fill-opacity="0.28"/>' +
        '  <rect class="pickle-shape" x="28" y="42" width="14" height="50" rx="7" stroke-width="2.5"/>' +
        '  <rect class="pickle-shape" x="53" y="45" width="14" height="47" rx="7" stroke-width="2.5"/>' +
        '  <rect class="pickle-shape" x="78" y="39" width="14" height="53" rx="7" stroke-width="2.5"/>' +
        '  <rect class="jar-lid-fill" x="24" y="14" width="72" height="12" rx="5" stroke-width="4"/>' +
        '  <path d="M 60 14 L 60 4" stroke="#1d4ed8" stroke-width="5" stroke-linecap="round"/>' +
        '</svg>'
      );
    }

    if (variantId === 'square3') {
      // Hranatější široká sklenice se 3 silnějšími okurkami
      return (
        '<svg class="jar-svg" viewBox="0 0 120 120">' +
        '  <rect class="jar-glass-fill" x="14" y="20" width="92" height="90" rx="12" stroke-width="5"/>' +
        '  <rect x="20" y="30" width="80" height="74" rx="8" fill="#bef264" fill-opacity="0.28"/>' +
        '  <rect class="pickle-shape" x="25" y="36" width="19" height="60" rx="9" stroke-width="2.5"/>' +
        '  <rect class="pickle-shape" x="50" y="33" width="20" height="64" rx="10" stroke-width="2.5"/>' +
        '  <rect class="pickle-shape" x="76" y="37" width="19" height="59" rx="9" stroke-width="2.5"/>' +
        '  <rect class="jar-lid-fill" x="22" y="10" width="76" height="12" rx="5" stroke-width="4"/>' +
        '</svg>'
      );
    }

    if (variantId === 'tall2') {
      // Vysoká úzká sklenice se 2 dlouhými okurkami
      return (
        '<svg class="jar-svg" viewBox="0 0 90 135">' +
        '  <rect class="jar-glass-fill" x="14" y="20" width="62" height="106" rx="12" stroke-width="5"/>' +
        '  <rect x="19" y="30" width="52" height="90" rx="8" fill="#bef264" fill-opacity="0.28"/>' +
        '  <rect class="pickle-shape" x="24" y="34" width="17" height="82" rx="8.5" stroke-width="2.5" transform="rotate(-3 32 75)"/>' +
        '  <rect class="pickle-shape" x="49" y="34" width="17" height="82" rx="8.5" stroke-width="2.5" transform="rotate(3 57 75)"/>' +
        '  <rect class="jar-lid-fill" x="20" y="10" width="50" height="12" rx="5" stroke-width="4"/>' +
        '</svg>'
      );
    }

    // Výchozí 'classic2': klasická zavařovačka se 2 silnějšími okurkami a víčkem s očkem
    return (
      '<svg class="jar-svg" viewBox="0 0 100 124">' +
      '  <rect class="jar-glass-fill" x="15" y="24" width="70" height="90" rx="15" stroke-width="5"/>' +
      '  <rect x="20" y="34" width="60" height="74" rx="10" fill="#bef264" fill-opacity="0.28"/>' +
      '  <rect class="pickle-shape" x="25" y="40" width="21" height="62" rx="10.5" stroke-width="2.5" transform="rotate(-5 35 71)"/>' +
      '  <rect class="pickle-shape" x="54" y="40" width="21" height="62" rx="10.5" stroke-width="2.5" transform="rotate(5 64 71)"/>' +
      '  <rect class="jar-lid-fill" x="23" y="14" width="54" height="12" rx="5" stroke-width="4"/>' +
      '  <path d="M 50 14 L 50 4" stroke="#1d4ed8" stroke-width="5" stroke-linecap="round"/>' +
      '</svg>'
    );
  }

  // --- VYKRESLENÍ HERNÍ SCÉNY A HUD ---
  function renderHud() {
    const st = Engine.getState();
    if (!st) return;

    dom.scoreValue.textContent = st.score;
    dom.bestValue.textContent = stats.bestScore;

    // Ukazatel vzduchu (5 bublin)
    let airHtml = '';
    for (let i = 0; i < Cfg.GAME.MAX_AIR; i++) {
      const emptyClass = i >= st.air ? ' empty' : '';
      airHtml += '<span class="air-puff' + emptyClass + '">💨</span>';
    }
    dom.airMeter.innerHTML = airHtml;
  }

  function renderArena() {
    const st = Engine.getState();
    if (!st) return;

    const rect = dom.arena.getBoundingClientRect();
    const w = rect.width || 320;
    const h = rect.height || 480;
    const minDim = Math.min(w, h);

    // Polštářek
    const cushionSize = Math.round(minDim * Cfg.GAME.CUSHION_RADIUS_RATIO * 2.15);
    dom.cushionActor.style.width = cushionSize + 'px';
    dom.cushionActor.style.height = Math.round(cushionSize * 1.15) + 'px';
    dom.cushionActor.style.left = (st.cushion.x * 100).toFixed(2) + '%';
    dom.cushionActor.style.top = (st.cushion.y * 100).toFixed(2) + '%';
    const deg = (st.cushion.angle * 180) / Math.PI;
    dom.cushionActor.style.transform = 'translate(-50%, -50%) rotate(' + deg.toFixed(1) + 'deg)';

    if (st.cushion.teleportWarn) {
      dom.cushionActor.classList.add('teleport-warn');
    } else {
      dom.cushionActor.classList.remove('teleport-warn');
    }

    // Sklenice (synchronizace DOM elementů podle uid)
    const activeUids = {};
    const baseJarSize = minDim * Cfg.GAME.JAR_RADIUS_RATIO * 2.05;

    for (let i = 0; i < st.jars.length; i++) {
      const jar = st.jars[i];
      activeUids[jar.uid] = true;

      let el = dom.jarsLayer.querySelector('[data-uid="' + jar.uid + '"]');
      if (!el) {
        el = document.createElement('div');
        el.className = 'jar-entity' + (jar.justSpawned ? ' spawning' : '');
        el.setAttribute('data-uid', jar.uid);
        el.innerHTML =
          buildJarSvgMarkup(jar.variantId) +
          '<div class="jar-timer-bar hidden"><div class="jar-timer-fill"></div></div>';
        dom.jarsLayer.appendChild(el);
      }

      const jw = Math.round(baseJarSize * jar.wRatio);
      const jh = Math.round(baseJarSize * jar.hRatio);
      el.style.width = jw + 'px';
      el.style.height = jh + 'px';
      el.style.left = (jar.x * 100).toFixed(2) + '%';
      el.style.top = (jar.y * 100).toFixed(2) + '%';

      const timerBar = el.querySelector('.jar-timer-bar');
      const timerFill = el.querySelector('.jar-timer-fill');
      if (jar.maxLife !== null && jar.lifeLeft !== null) {
        timerBar.classList.remove('hidden');
        const pct = Math.max(0, Math.min(100, (jar.lifeLeft / jar.maxLife) * 100));
        timerFill.style.width = pct.toFixed(1) + '%';
        timerFill.className =
          'jar-timer-fill' + (pct < 28 ? ' danger' : pct < 55 ? ' warn' : '');
      } else {
        timerBar.classList.add('hidden');
      }
    }

    // Odstranění už neexistujících sklenic
    const existing = dom.jarsLayer.querySelectorAll('.jar-entity');
    for (let i = 0; i < existing.length; i++) {
      const uid = existing[i].getAttribute('data-uid');
      if (!activeUids[uid]) {
        existing[i].remove();
      }
    }
  }

  // --- VIZUÁLNÍ EFEKTY (obláček prdu, střepy sklenice, letící skóre) ---
  function spawnFartCloudFx(origin, isHit) {
    const dirX = Math.sin(origin.angle);
    const dirY = -Math.cos(origin.angle);
    const count = isHit ? 5 : 3;

    for (let i = 0; i < count; i++) {
      const cloud = document.createElement('div');
      cloud.className = 'fart-cloud';
      const spread = (Math.random() - 0.5) * 0.45;
      const a = origin.angle + spread;
      const dist = (45 + Math.random() * 85) * (isHit ? 1.35 : 0.95);
      const size = 24 + Math.random() * 24;

      cloud.style.width = size + 'px';
      cloud.style.height = size + 'px';
      cloud.style.left = (origin.x * 100 + dirX * 4).toFixed(1) + '%';
      cloud.style.top = (origin.y * 100 + dirY * 4).toFixed(1) + '%';
      cloud.style.setProperty('--dx', Math.round(Math.sin(a) * dist) + 'px');
      cloud.style.setProperty('--dy', Math.round(-Math.cos(a) * dist) + 'px');

      dom.fxLayer.appendChild(cloud);
      setTimeout(function () { cloud.remove(); }, 480);
    }
  }

  function spawnSmashFx(jar) {
    // Skleněné střepy
    for (let i = 0; i < 9; i++) {
      const shard = document.createElement('div');
      shard.className = 'glass-shard';
      const a = (Math.PI * 2 * i) / 9 + Math.random() * 0.4;
      const dist = 35 + Math.random() * 55;
      shard.style.left = (jar.x * 100).toFixed(1) + '%';
      shard.style.top = (jar.y * 100).toFixed(1) + '%';
      shard.style.setProperty('--dx', Math.round(Math.cos(a) * dist) + 'px');
      shard.style.setProperty('--dy', Math.round(Math.sin(a) * dist) + 'px');
      dom.fxLayer.appendChild(shard);
      setTimeout(function () { shard.remove(); }, 580);
    }

    // +2 / +3 okurky
    const badge = document.createElement('div');
    badge.className = 'float-score';
    badge.textContent = '+' + jar.pickles + ' 🥒';
    badge.style.left = (jar.x * 100).toFixed(1) + '%';
    badge.style.top = (jar.y * 100).toFixed(1) + '%';
    dom.fxLayer.appendChild(badge);
    setTimeout(function () { badge.remove(); }, 780);
  }

  // --- OVLÁDÁNÍ A HERNÍ SMYČKA ---
  function handleArenaTap(e) {
    if (e) e.preventDefault();
    const st = Engine.getState();
    if (!st || st.isGameOver || st.isPaused) return;

    const rect = dom.arena.getBoundingClientRect();
    const aspect = rect.width && rect.height ? rect.width / rect.height : 0.65;
    const res = Engine.triggerFart(aspect);
    if (!res) return;

    // Animace smrsknutí polštářku
    dom.cushionActor.classList.remove('squish');
    void dom.cushionActor.offsetWidth;
    dom.cushionActor.classList.add('squish');
    setTimeout(function () {
      dom.cushionActor.classList.remove('squish');
    }, 150);

    playFartSound(res.hit);
    spawnFartCloudFx(res.origin, res.hit);

    if (res.hit) {
      playGlassSmashSound();
      spawnSmashFx(res.jar);
      triggerHaptic('heavy');
      setStatus(t('statusHit', { n: res.gained }), 'hit');
    } else {
      triggerHaptic('error');
      setStatus(t('statusMiss', { air: res.air }), 'miss');
    }

    renderHud();
    renderArena();
    saveStateNow();

    if (res.isGameOver) {
      handleGameOverEvaluation(res.score);
    }
  }

  function handleGameOverEvaluation(finalScore) {
    setStatus(t('statusGameOver'), 'miss');

    let isNewRecord = false;
    let justUnlockedRoyal = false;

    if (finalScore > stats.bestScore) {
      stats.bestScore = finalScore;
      isNewRecord = true;
    }

    if (!stats.royalUnlocked && finalScore >= Cfg.GAME.ROYAL_UNLOCK_SCORE) {
      stats.royalUnlocked = true;
      justUnlockedRoyal = true;
      settings.royalMode = true;
      applyRoyalTheme();
      saveSettings();
    }

    saveStats();
    renderHud();
    updateRoyalSettingsUI();

    if (isNewRecord || justUnlockedRoyal) {
      playFanfareSound();
    }

    dom.finalScoreVal.textContent = finalScore;
    dom.finalBestVal.textContent = stats.bestScore;
    dom.newRecordBanner.classList.toggle('hidden', !isNewRecord);
    dom.royalUnlockedBanner.classList.toggle('hidden', !justUnlockedRoyal);

    openModal('modalGameOver');
  }

  function gameLoop(timestamp) {
    if (!lastFrameTime) lastFrameTime = timestamp;
    const dt = (timestamp - lastFrameTime) / 1000;
    lastFrameTime = timestamp;

    const st = Engine.getState();
    if (st && !st.isGameOver && !st.isPaused) {
      const tickRes = Engine.step(dt);
      if (tickRes.expiredJars.length > 0) {
        setStatus(t('statusJarExpired'), '');
      }
      renderArena();
      scheduleStateSave();
    }

    rafId = requestAnimationFrame(gameLoop);
  }

  function startNewSession() {
    closeAllModals();
    dom.jarsLayer.innerHTML = '';
    dom.fxLayer.innerHTML = '';
    Engine.startNewGame();
    updatePauseButtonUI();
    setStatus(t('statusReady'), '');
    renderHud();
    renderArena();
    saveStateNow();
  }

  function updatePauseButtonUI() {
    const st = Engine.getState();
    const paused = st && st.isPaused;
    dom.pauseIcon.textContent = paused ? '▶️' : '⏸️';
    dom.pauseLabel.textContent = paused ? t('resume') : t('pause');
  }

  function togglePause() {
    const st = Engine.getState();
    if (!st || st.isGameOver) return;
    const nextPaused = !st.isPaused;
    Engine.setPaused(nextPaused);
    updatePauseButtonUI();
    setStatus(nextPaused ? t('statusPaused') : t('statusReady'), '');
    saveStateNow();
  }

  // --- ROYAL MOTIV A MODÁLNÍ OKNA ---
  function applyRoyalTheme() {
    const active = stats.royalUnlocked && settings.royalMode;
    document.body.classList.toggle('royal-mode', active);
    dom.royalBadge.classList.toggle('hidden', !active);
  }

  function updateRoyalSettingsUI() {
    dom.toggleRoyal.disabled = !stats.royalUnlocked;
    dom.toggleRoyal.checked = stats.royalUnlocked && settings.royalMode;
    dom.royalHint.textContent = stats.royalUnlocked
      ? t('royalUnlockedHint')
      : t('royalLockedHint');
  }

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.remove('hidden');

    const st = Engine.getState();
    if (st && !st.isGameOver && !st.isPaused) {
      Engine.setPaused(true);
      updatePauseButtonUI();
    }
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.add('hidden');
  }

  function closeAllModals() {
    const modals = document.querySelectorAll('.modal-backdrop');
    for (let i = 0; i < modals.length; i++) {
      modals[i].classList.add('hidden');
    }
  }

  function bindEvents() {
    dom.arena.addEventListener('pointerdown', handleArenaTap);

    dom.btnNewGame.addEventListener('click', function () {
      const st = Engine.getState();
      if (st && !st.isGameOver && st.score > 0) {
        openModal('modalConfirmNew');
      } else {
        startNewSession();
      }
    });

    dom.btnConfirmNewYes.addEventListener('click', startNewSession);
    dom.btnPlayAgain.addEventListener('click', startNewSession);
    dom.btnPause.addEventListener('click', togglePause);

    dom.btnHelp.addEventListener('click', function () {
      openModal('modalHelp');
    });

    dom.btnSettings.addEventListener('click', function () {
      updateRoyalSettingsUI();
      openModal('modalSettings');
    });

    const closeBtns = document.querySelectorAll('[data-close]');
    for (let i = 0; i < closeBtns.length; i++) {
      closeBtns[i].addEventListener('click', function () {
        closeModal(this.getAttribute('data-close'));
      });
    }

    dom.toggleSound.addEventListener('change', function () {
      settings.sound = !!this.checked;
      saveSettings();
    });

    dom.toggleHaptics.addEventListener('change', function () {
      settings.haptics = !!this.checked;
      saveSettings();
    });

    dom.selectLang.addEventListener('change', function () {
      settings.lang = this.value === 'en' ? 'en' : 'cs';
      saveSettings();
      applyTranslations();
    });

    dom.toggleRoyal.addEventListener('change', function () {
      if (!stats.royalUnlocked) return;
      settings.royalMode = !!this.checked;
      applyRoyalTheme();
      saveSettings();
    });
  }

  function cacheDom() {
    dom.scoreValue = document.getElementById('scoreValue');
    dom.bestValue = document.getElementById('bestValue');
    dom.airMeter = document.getElementById('airMeter');
    dom.royalBadge = document.getElementById('royalBadge');
    dom.statusBar = document.getElementById('statusBar');
    dom.arena = document.getElementById('arena');
    dom.jarsLayer = document.getElementById('jarsLayer');
    dom.fxLayer = document.getElementById('fxLayer');
    dom.cushionActor = document.getElementById('cushionActor');
    dom.btnNewGame = document.getElementById('btnNewGame');
    dom.btnPause = document.getElementById('btnPause');
    dom.pauseIcon = document.getElementById('pauseIcon');
    dom.pauseLabel = document.getElementById('pauseLabel');
    dom.btnHelp = document.getElementById('btnHelp');
    dom.btnSettings = document.getElementById('btnSettings');
    dom.btnConfirmNewYes = document.getElementById('btnConfirmNewYes');
    dom.btnPlayAgain = document.getElementById('btnPlayAgain');
    dom.toggleSound = document.getElementById('toggleSound');
    dom.toggleHaptics = document.getElementById('toggleHaptics');
    dom.selectLang = document.getElementById('selectLang');
    dom.toggleRoyal = document.getElementById('toggleRoyal');
    dom.royalHint = document.getElementById('royalHint');
    dom.finalScoreVal = document.getElementById('finalScoreVal');
    dom.finalBestVal = document.getElementById('finalBestVal');
    dom.newRecordBanner = document.getElementById('newRecordBanner');
    dom.royalUnlockedBanner = document.getElementById('royalUnlockedBanner');
  }

  // --- INICIALIZACE APLIKACE ---
  async function init() {
    cacheDom();

    // Načtení nastavení (s autodetekcí jazyka zařízení při prvním spuštění)
    const rawSettings = await storageRead(Cfg.STORAGE_KEYS.SETTINGS);
    if (rawSettings) {
      try {
        const parsed = JSON.parse(rawSettings);
        settings = Object.assign(settings, parsed);
      } catch (e) {}
    } else {
      const navLang = (navigator.language || '').toLowerCase();
      settings.lang = navLang.startsWith('cs') || navLang.startsWith('sk') ? 'cs' : 'en';
      saveSettings();
    }

    // Načtení statistik
    const rawStats = await storageRead(Cfg.STORAGE_KEYS.STATS);
    if (rawStats) {
      try {
        const parsedStats = JSON.parse(rawStats);
        stats = Object.assign(stats, parsedStats);
      } catch (e) {}
    }

    dom.toggleSound.checked = settings.sound;
    dom.toggleHaptics.checked = settings.haptics;
    dom.selectLang.value = settings.lang;
    applyRoyalTheme();
    applyTranslations();
    bindEvents();

    // Obnova uložené partie (ošetření dohrané hry po restartu aplikace!)
    const rawState = await storageRead(Cfg.STORAGE_KEYS.STATE);
    const restored = Engine.restoreFromJSON(rawState);

    if (restored) {
      const st = Engine.getState();
      renderHud();
      renderArena();
      updatePauseButtonUI();

      if (st.isGameOver) {
        // Nikdy znovu nespouštět výherní/proherní modál ani fanfáru po restartu
        setStatus(t('statusGameOver'), 'miss');
      } else if (st.isPaused) {
        setStatus(t('statusPaused'), '');
      } else {
        setStatus(t('statusReady'), '');
      }
    } else {
      startNewSession();
    }

    lastFrameTime = 0;
    rafId = requestAnimationFrame(gameLoop);
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    init: init
  };
})();
