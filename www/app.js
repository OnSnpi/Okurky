window.Okurky = window.Okurky || {};

window.Okurky.App = (function () {
  const Cfg = window.Okurky.Config;
  const Engine = window.Okurky.Engine;

  let settings = {
    sound: true,
    haptics: true,
    lang: 'cs',
    theme: 'classic'
  };

  let stats = {
    bestScore: 0,
    unlockedThemes: ['classic']
  };

  let audioCtx = null;
  let noiseBuffer = null;
  let rafId = null;
  let lastFrameTime = 0;
  let saveDebounceTimer = null;
  let gameOverOpenedAt = 0;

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

  // --- ORGANICKÝ WEB AUDIO SYNTETIZÁTOR ---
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

  // Hlasitý, sytý zvuk prdícího polštářku (dolní propust + basový sub + pulzní prskání)
  function playFartSound(isHit) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const stylePick = Math.random();
    const isShortSqueak = stylePick < 0.25;
    const isLongFlutter = stylePick > 0.70;

    const duration = isShortSqueak
      ? 0.20 + Math.random() * 0.06
      : isLongFlutter
        ? 0.48 + Math.random() * 0.14
        : 0.30 + Math.random() * 0.10;

    const jitter = 0.88 + Math.random() * 0.24;
    const volScale = 0.90 + Math.random() * 0.20;

    // 1. Hlavní pilovitý oscilátor gumové membrány
    const mainOsc = ctx.createOscillator();
    mainOsc.type = 'sawtooth';
    const fStart = (isShortSqueak ? 96 : 74) * jitter;
    const fMid = (isLongFlutter ? 58 : 78) * jitter;
    const fEnd = (isShortSqueak ? 52 : 36) * jitter;

    mainOsc.frequency.setValueAtTime(fStart, now);
    mainOsc.frequency.linearRampToValueAtTime(fMid, now + duration * 0.32);
    mainOsc.frequency.exponentialRampToValueAtTime(Math.max(28, fEnd), now + duration);

    // 2. Basový sub-oscilátor pro plnou hlasitost a tlak na reproduktoru mobilu
    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(fStart * 0.5, now);
    subOsc.frequency.exponentialRampToValueAtTime(Math.max(22, fEnd * 0.5), now + duration);

    // 3. Rychlé "prskání" okraje polštářku (FM + AM modulace)
    const flutterOsc = ctx.createOscillator();
    flutterOsc.type = 'sawtooth';
    const flutterStart = (isLongFlutter ? 36 : 28) + Math.random() * 10;
    const flutterEnd = 15 + Math.random() * 7;
    flutterOsc.frequency.setValueAtTime(flutterStart, now);
    flutterOsc.frequency.exponentialRampToValueAtTime(flutterEnd, now + duration);

    const fmGain = ctx.createGain();
    fmGain.gain.setValueAtTime(20 * jitter, now);
    flutterOsc.connect(fmGain);
    fmGain.connect(mainOsc.frequency);

    const chopGain = ctx.createGain();
    chopGain.gain.setValueAtTime(0.62, now);
    const amDepth = ctx.createGain();
    amDepth.gain.setValueAtTime(0.38, now);
    flutterOsc.connect(amDepth);
    amDepth.connect(chopGain.gain);

    // 4. Rezonanční dolní propust (zachová basy i drsné prskání)
    const lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.frequency.setValueAtTime(680 * jitter, now);
    lpFilter.frequency.exponentialRampToValueAtTime(240 * jitter, now + duration);
    lpFilter.Q.setValueAtTime(4.2, now);

    // Mírné zkreslení (waveshaper) pro autentické "gumové" zabarvení
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;

    const masterEnv = ctx.createGain();
    const attack = 0.010 + Math.random() * 0.006;
    masterEnv.gain.setValueAtTime(0.001, now);
    masterEnv.gain.linearRampToValueAtTime(0.85 * volScale, now + attack);
    masterEnv.gain.setValueAtTime(0.75 * volScale, now + duration * 0.72);
    masterEnv.gain.exponentialRampToValueAtTime(0.001, now + duration);

    mainOsc.connect(chopGain);
    subOsc.connect(chopGain);
    chopGain.connect(lpFilter);
    lpFilter.connect(shaper);
    shaper.connect(masterEnv);
    masterEnv.connect(ctx.destination);

    mainOsc.start(now);
    subOsc.start(now);
    flutterOsc.start(now);
    mainOsc.stop(now + duration + 0.02);
    subOsc.stop(now + duration + 0.02);
    flutterOsc.stop(now + duration + 0.02);
  }

  // Hlasité tříštění skla: ostrý náraz šumu + kaskáda cinkajících skleněných střepů
  function playGlassSmashSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const baseTime = ctx.currentTime + 0.04;

    // 1. Hlavní ostrý zvuk prasknutí skla (širokopásmový vysoký šum)
    if (noiseBuffer) {
      const burst = ctx.createBufferSource();
      burst.buffer = noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1650, baseTime);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, baseTime);
      env.gain.linearRampToValueAtTime(0.75, baseTime + 0.004);
      env.gain.exponentialRampToValueAtTime(0.001, baseTime + 0.16);

      burst.connect(hp);
      hp.connect(env);
      env.connect(ctx.destination);
      burst.start(baseTime, Math.random() * 0.5, 0.18);
    }

    // 2. Kaskáda cinkajících padajících střepů (ne harmonické pípání, ale ostré skleněné dozvuky)
    const shardFreqs = [2480, 3190, 4120, 2890, 4760, 3540, 5280];
    for (let i = 0; i < shardFreqs.length; i++) {
      const delay = 0.015 + i * 0.024 + Math.random() * 0.025;
      const dur = 0.045 + Math.random() * 0.055;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      const f = shardFreqs[i] * (0.9 + Math.random() * 0.2);
      osc.frequency.setValueAtTime(f, baseTime + delay);
      osc.frequency.exponentialRampToValueAtTime(f * 0.82, baseTime + delay + dur);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, baseTime + delay);
      g.gain.linearRampToValueAtTime(0.28, baseTime + delay + 0.003);
      g.gain.exponentialRampToValueAtTime(0.001, baseTime + delay + dur);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(baseTime + delay);
      osc.stop(baseTime + delay + dur + 0.01);
    }
  }

  function playTrampolineSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.16);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  function playPickupSound() {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [587.33, 880].forEach(function (freq, idx) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const t = now + idx * 0.065;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.18);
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

  function getThemeDisplayName(themeId) {
    if (themeId === 'emerald') return t('themeEmerald');
    if (themeId === 'tournament') return t('themeTournament');
    if (themeId === 'royal') return t('themeRoyal');
    return t('themeClassic');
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
    updateSettingsModalUI();
  }

  function setStatus(text, tone) {
    dom.statusBar.textContent = text;
    dom.statusBar.className = 'status-bar' + (tone ? ' ' + tone : '');
  }

  // --- VYKRESLENÍ SKLENIC DLE KRESBY DĚTÍ (4 OKURKOVÉ + 1 CHILLI) ---
  function buildJarSvgMarkup(variantId) {
    if (variantId === 'chilli') {
      return (
        '<svg class="jar-svg" viewBox="0 0 100 124">' +
        '  <rect class="jar-glass-fill" x="15" y="24" width="70" height="90" rx="15" stroke-width="5"/>' +
        '  <rect x="20" y="34" width="60" height="74" rx="10" fill="#fca5a5" fill-opacity="0.34"/>' +
        '  <path class="chilli-stem" d="M 35 45 C 33 39 36 37 39 38"/>' +
        '  <path class="chilli-pod" d="M 32 45 C 40 44 45 58 41 78 C 38 92 31 101 27 102 C 25 97 29 84 29 70 C 29 56 28 47 32 45 Z"/>' +
        '  <path class="chilli-stem" d="M 64 45 C 66 39 63 37 60 38"/>' +
        '  <path class="chilli-pod" d="M 67 45 C 59 44 54 58 58 78 C 61 92 68 101 72 102 C 74 97 70 84 70 70 C 70 56 71 47 67 45 Z"/>' +
        '  <rect class="chilli-lid-fill" x="23" y="14" width="54" height="12" rx="5" stroke-width="4"/>' +
        '  <path d="M 50 14 L 50 4" stroke="#991b1b" stroke-width="5" stroke-linecap="round"/>' +
        '</svg>'
      );
    }

    if (variantId === 'wide3') {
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

    let airHtml = '';
    for (let i = 0; i < Cfg.GAME.MAX_AIR; i++) {
      const emptyClass = i >= st.air ? ' empty' : '';
      airHtml += '<span class="air-dot' + emptyClass + '"></span>';
    }
    dom.airMeter.innerHTML = airHtml;

    dom.btnUndo.disabled = !Engine.canUndo();
  }

  function renderArena() {
    const st = Engine.getState();
    if (!st) return;

    const rect = dom.arena.getBoundingClientRect();
    const w = rect.width || 320;
    const h = rect.height || 480;
    const minDim = Math.min(w, h);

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

    // Vizuální zobrazení aktivního bonusu (Dvojitý výdech / Obří vlna / Zpomalení)
    const bonus = st.activeBonus;
    const isDouble = Boolean(bonus && bonus.type === 'double');
    const isMega = Boolean(bonus && bonus.type === 'mega');

    dom.backNozzle.classList.toggle('hidden', !isDouble);
    dom.backAimGuide.classList.toggle('hidden', !isDouble);
    dom.aimGuide.classList.toggle('mega-aim', isMega);
    dom.backAimGuide.classList.toggle('mega-aim', isMega);

    if (bonus) {
      dom.activeBonusBadge.classList.remove('hidden');
      if (bonus.type === 'double') {
        dom.activeBonusBadge.textContent = t('bonusDouble', { n: bonus.charges });
      } else if (bonus.type === 'mega') {
        dom.activeBonusBadge.textContent = t('bonusMega', { n: bonus.charges });
      } else if (bonus.type === 'slow') {
        dom.activeBonusBadge.textContent = t('bonusSlow', { s: Math.ceil(bonus.timeLeft) });
      }
    } else {
      dom.activeBonusBadge.classList.add('hidden');
    }

    // Kameny a trampolíny
    const rocks = st.rocks || [];
    const activeRockUids = {};
    const rockSize = Math.round(minDim * 0.145);

    for (let i = 0; i < rocks.length; i++) {
      const rock = rocks[i];
      activeRockUids[rock.uid] = true;
      let rEl = dom.rocksLayer.querySelector('[data-uid="' + rock.uid + '"]');
      if (!rEl) {
        rEl = document.createElement('div');
        rEl.className = 'rock-entity';
        rEl.setAttribute('data-uid', rock.uid);
        rEl.innerHTML = buildRockSvgMarkup(rock.isTrampoline) +
          '<div class="jar-timer-bar"><div class="jar-timer-fill"></div></div>';
        dom.rocksLayer.appendChild(rEl);
      }

      if (rock.justBounced) {
        rEl.classList.remove('bounce-anim');
        void rEl.offsetWidth;
        rEl.classList.add('bounce-anim');
      }

      rEl.style.width = rockSize + 'px';
      rEl.style.height = rockSize + 'px';
      rEl.style.left = (rock.x * 100).toFixed(2) + '%';
      rEl.style.top = (rock.y * 100).toFixed(2) + '%';

      const rFill = rEl.querySelector('.jar-timer-fill');
      const rPct = Math.max(0, Math.min(100, (rock.lifeLeft / rock.maxLife) * 100));
      rFill.style.width = rPct.toFixed(1) + '%';
    }

    const existingRocks = dom.rocksLayer.querySelectorAll('.rock-entity');
    for (let i = 0; i < existingRocks.length; i++) {
      if (!activeRockUids[existingRocks[i].getAttribute('data-uid')]) {
        existingRocks[i].remove();
      }
    }

    // Klikací bonusové předměty na ploše
    const pickups = st.pickups || [];
    const activePickupUids = {};
    const pickupIcons = { double: '↔️', mega: '📢', slow: '🧊', air: '💨' };

    for (let i = 0; i < pickups.length; i++) {
      const pk = pickups[i];
      activePickupUids[pk.uid] = true;
      let pEl = dom.bonusLayer.querySelector('[data-uid="' + pk.uid + '"]');
      if (!pEl) {
        pEl = document.createElement('div');
        pEl.className = 'bonus-item';
        pEl.setAttribute('data-uid', pk.uid);
        pEl.innerHTML = '<div class="bonus-bubble">' + (pickupIcons[pk.type] || '⭐') + '</div>';
        pEl.addEventListener('pointerdown', function (ev) {
          ev.stopPropagation();
          ev.preventDefault();
          handlePickupTap(pk.uid);
        });
        dom.bonusLayer.appendChild(pEl);
      }
      pEl.style.left = (pk.x * 100).toFixed(2) + '%';
      pEl.style.top = (pk.y * 100).toFixed(2) + '%';
    }

    const existingPickups = dom.bonusLayer.querySelectorAll('.bonus-item');
    for (let i = 0; i < existingPickups.length; i++) {
      if (!activePickupUids[existingPickups[i].getAttribute('data-uid')]) {
        existingPickups[i].remove();
      }
    }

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

    const existing = dom.jarsLayer.querySelectorAll('.jar-entity');
    for (let i = 0; i < existing.length; i++) {
      const uid = existing[i].getAttribute('data-uid');
      if (!activeUids[uid]) {
        existing[i].remove();
      }
    }
  }

  function buildRockSvgMarkup(isTrampoline) {
    if (isTrampoline) {
      return (
        '<svg class="rock-svg" viewBox="0 0 100 100">' +
        '  <path d="M 18 76 Q 12 46 34 38 Q 52 32 70 40 Q 88 48 82 76 Q 50 86 18 76 Z" fill="#64748b" stroke="#334155" stroke-width="4.5"/>' +
        '  <path d="M 28 38 L 36 22 M 72 38 L 64 22" stroke="#f59e0b" stroke-width="4.5" stroke-linecap="round"/>' +
        '  <rect x="20" y="14" width="60" height="11" rx="5.5" fill="#facc15" stroke="#b45309" stroke-width="3.5"/>' +
        '</svg>'
      );
    }
    return (
      '<svg class="rock-svg" viewBox="0 0 100 100">' +
      '  <path d="M 16 72 Q 10 38 35 24 Q 58 14 78 30 Q 92 48 82 74 Q 50 86 16 72 Z" fill="#94a3b8" stroke="#475569" stroke-width="5"/>' +
      '  <path d="M 30 36 Q 46 28 60 35" fill="none" stroke="#e2e8f0" stroke-width="4" stroke-linecap="round"/>' +
      '</svg>'
    );
  }

  function triggerScreenFlash(colorClass, shake) {
    dom.screenFlash.className = 'screen-flash';
    void dom.screenFlash.offsetWidth;
    dom.screenFlash.classList.add(colorClass);

    if (shake) {
      dom.arena.classList.remove('shake');
      void dom.arena.offsetWidth;
      dom.arena.classList.add('shake');
    }
  }

  // --- VIZUÁLNÍ EFEKTY ---
  function spawnFartCloudFx(origin, isHit) {
    const angles = origin.isDouble ? [origin.angle, origin.angle + Math.PI] : [origin.angle];
    const scaleBonus = origin.isMega ? 1.65 : 1.0;

    for (let aIdx = 0; aIdx < angles.length; aIdx++) {
      const baseA = angles[aIdx];
      const dirX = Math.sin(baseA);
      const dirY = -Math.cos(baseA);
      const count = (isHit ? 5 : 3) + (origin.isMega ? 3 : 0);

      for (let i = 0; i < count; i++) {
        const cloud = document.createElement('div');
        cloud.className = 'fart-cloud';
        const spread = (Math.random() - 0.5) * (origin.isMega ? 0.85 : 0.45);
        const a = baseA + spread;
        const dist = (45 + Math.random() * 85) * (isHit ? 1.35 : 0.95) * scaleBonus;
        const size = (24 + Math.random() * 24) * scaleBonus;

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
  }

  function spawnSmashFx(jar) {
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

    const badge = document.createElement('div');
    badge.className = 'float-score' + (jar.isChilli ? ' chilli-penalty' : '');
    badge.textContent = jar.isChilli ? '-1 💨 🌶️' : '+' + jar.pickles + ' 🥒';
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
      for (let i = 0; i < res.jars.length; i++) {
        spawnSmashFx(res.jars[i]);
      }
      triggerScreenFlash('flash-green', false);
      triggerHaptic('heavy');
      setStatus(t('statusHit', { n: res.gained }), 'hit');
    } else if (res.hitChilli) {
      playGlassSmashSound();
      for (let i = 0; i < res.jars.length; i++) {
        spawnSmashFx(res.jars[i]);
      }
      triggerScreenFlash('flash-red', true);
      triggerHaptic('error');
      setStatus(t('statusChilliHit', { air: res.air }), 'miss');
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
    let newlyUnlockedTheme = null;

    if (finalScore > stats.bestScore) {
      stats.bestScore = finalScore;
      isNewRecord = true;
    }

    if (!Array.isArray(stats.unlockedThemes)) {
      stats.unlockedThemes = ['classic'];
    }

    const themeOrder = ['emerald', 'tournament', 'royal'];
    for (let i = 0; i < themeOrder.length; i++) {
      const th = themeOrder[i];
      const req = Cfg.THEME_UNLOCKS[th];
      if (finalScore >= req && stats.unlockedThemes.indexOf(th) === -1) {
        stats.unlockedThemes.push(th);
        newlyUnlockedTheme = th;
      }
    }

    if (newlyUnlockedTheme) {
      settings.theme = newlyUnlockedTheme;
      applyTheme();
      saveSettings();
    }

    saveStats();
    renderHud();
    updateSettingsModalUI();

    if (isNewRecord || newlyUnlockedTheme) {
      playFanfareSound();
    }

    dom.finalScoreVal.textContent = finalScore;
    dom.finalBestVal.textContent = stats.bestScore;
    dom.newRecordBanner.classList.toggle('hidden', !isNewRecord);

    if (newlyUnlockedTheme) {
      dom.themeUnlockedBanner.textContent = t('unlockedThemeFmt', {
        name: getThemeDisplayName(newlyUnlockedTheme)
      });
      dom.themeUnlockedBanner.classList.remove('hidden');
    } else {
      dom.themeUnlockedBanner.classList.add('hidden');
    }

    setTimeout(function () {
      gameOverOpenedAt = Date.now();
      openModal('modalGameOver');
    }, 220);
  }

  function handlePickupTap(uid) {
    const res = Engine.collectPickup(uid);
    if (!res) return;
    playPickupSound();
    triggerHaptic('medium');
    if (res.type === 'air') {
      setStatus(t('bonusAirPicked'), 'hit');
    }
    renderHud();
    renderArena();
    saveStateNow();
  }

  function gameLoop(timestamp) {
    if (!lastFrameTime) lastFrameTime = timestamp;
    const dt = (timestamp - lastFrameTime) / 1000;
    lastFrameTime = timestamp;

    const st = Engine.getState();
    if (st && !st.isGameOver && !st.isPaused) {
      const rect = dom.arena.getBoundingClientRect();
      const aspect = rect.width && rect.height ? rect.width / rect.height : 0.62;
      const tickRes = Engine.step(dt, aspect);
      if (tickRes.bouncedTrampoline) {
        playTrampolineSound();
      }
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
    dom.rocksLayer.innerHTML = '';
    dom.bonusLayer.innerHTML = '';
    dom.fxLayer.innerHTML = '';
    Engine.startNewGame();
    updatePauseButtonUI();
    setStatus(t('statusReady'), '');
    renderHud();
    renderArena();
    saveStateNow();
  }

  function handleUndo() {
    if (!Engine.undo()) return;
    dom.jarsLayer.innerHTML = '';
    updatePauseButtonUI();
    setStatus(t('statusUndone'), '');
    renderHud();
    renderArena();
    saveStateNow();
  }

  function updatePauseButtonUI() {
    const st = Engine.getState();
    const paused = st && st.isPaused;
    dom.pauseLabel.textContent = paused ? '▶' : '⏸️';
    dom.btnPause.setAttribute('aria-label', paused ? t('resume') : t('pause'));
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

  // --- MOTIVY A NASTAVENÍ (Diffequa / Homino dlaždice) ---
  function applyTheme() {
    document.body.classList.remove('theme-emerald', 'theme-tournament', 'theme-royal');
    if (settings.theme === 'emerald') {
      document.body.classList.add('theme-emerald');
    } else if (settings.theme === 'tournament') {
      document.body.classList.add('theme-tournament');
    } else if (settings.theme === 'royal') {
      document.body.classList.add('theme-royal');
    }
  }

  function isThemeUnlocked(themeId) {
    if (themeId === 'classic') return true;
    return Array.isArray(stats.unlockedThemes) && stats.unlockedThemes.indexOf(themeId) !== -1;
  }

  function updateSettingsModalUI() {
    dom.settingsBestVal.textContent = stats.bestScore;

    dom.btnLangCs.classList.toggle('active', settings.lang === 'cs');
    dom.btnLangEn.classList.toggle('active', settings.lang === 'en');

    dom.btnToggleSound.classList.toggle('active', settings.sound);
    dom.soundTileText.textContent = settings.sound ? t('soundOn') : t('soundOff');

    dom.btnToggleHaptics.classList.toggle('active', settings.haptics);
    dom.hapticsTileText.textContent = settings.haptics ? t('hapticsOn') : t('hapticsOff');

    const themeTiles = document.querySelectorAll('.theme-tile');
    for (let i = 0; i < themeTiles.length; i++) {
      const tile = themeTiles[i];
      const th = tile.getAttribute('data-theme');
      const unlocked = isThemeUnlocked(th);
      tile.classList.toggle('active', settings.theme === th);
      tile.classList.toggle('locked', !unlocked);

      const statusEl = tile.querySelector('.theme-status');
      if (statusEl) {
        if (th === 'classic') {
          statusEl.textContent = t('statusBase');
        } else if (unlocked) {
          statusEl.textContent = t('statusUnlocked');
        } else {
          statusEl.textContent = t('statusLockedFmt', { n: Cfg.THEME_UNLOCKS[th] });
        }
      }
    }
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
    dom.btnUndo.addEventListener('click', handleUndo);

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
      updateSettingsModalUI();
      openModal('modalSettings');
    });

    const closeBtns = document.querySelectorAll('[data-close]');
    for (let i = 0; i < closeBtns.length; i++) {
      closeBtns[i].addEventListener('click', function () {
        closeModal(this.getAttribute('data-close'));
      });
    }

    // Klepnutí na pozadí mimo okno Konec hry dialog zavře a ukáže plochu (s ochranou proti dozvuku dotyku)
    const gameOverModal = document.getElementById('modalGameOver');
    if (gameOverModal) {
      gameOverModal.addEventListener('click', function (e) {
        if (e.target === gameOverModal && Date.now() - gameOverOpenedAt > 400) {
          closeModal('modalGameOver');
        }
      });
    }

    dom.btnLangCs.addEventListener('click', function () {
      settings.lang = 'cs';
      saveSettings();
      applyTranslations();
    });

    dom.btnLangEn.addEventListener('click', function () {
      settings.lang = 'en';
      saveSettings();
      applyTranslations();
    });

    dom.btnToggleSound.addEventListener('click', function () {
      settings.sound = !settings.sound;
      saveSettings();
      updateSettingsModalUI();
      if (settings.sound) {
        playFartSound(false);
      }
    });

    dom.btnToggleHaptics.addEventListener('click', function () {
      settings.haptics = !settings.haptics;
      saveSettings();
      updateSettingsModalUI();
      if (settings.haptics) {
        triggerHaptic('medium');
      }
    });

    const themeTiles = document.querySelectorAll('.theme-tile');
    for (let i = 0; i < themeTiles.length; i++) {
      themeTiles[i].addEventListener('click', function () {
        const th = this.getAttribute('data-theme');
        if (!isThemeUnlocked(th)) return;
        settings.theme = th;
        applyTheme();
        saveSettings();
        updateSettingsModalUI();
      });
    }
  }

  function cacheDom() {
    dom.scoreValue = document.getElementById('scoreValue');
    dom.bestValue = document.getElementById('bestValue');
    dom.airMeter = document.getElementById('airMeter');
    dom.statusBar = document.getElementById('statusBar');
    dom.arena = document.getElementById('arena');
    dom.rocksLayer = document.getElementById('rocksLayer');
    dom.jarsLayer = document.getElementById('jarsLayer');
    dom.bonusLayer = document.getElementById('bonusLayer');
    dom.fxLayer = document.getElementById('fxLayer');
    dom.screenFlash = document.getElementById('screenFlash');
    dom.activeBonusBadge = document.getElementById('activeBonusBadge');
    dom.cushionActor = document.getElementById('cushionActor');
    dom.aimGuide = document.getElementById('aimGuide');
    dom.backAimGuide = document.getElementById('backAimGuide');
    dom.backNozzle = document.getElementById('backNozzle');
    dom.btnUndo = document.getElementById('btnUndo');
    dom.btnHelp = document.getElementById('btnHelp');
    dom.btnPause = document.getElementById('btnPause');
    dom.pauseLabel = document.getElementById('pauseLabel');
    dom.btnNewGame = document.getElementById('btnNewGame');
    dom.btnSettings = document.getElementById('btnSettings');
    dom.btnConfirmNewYes = document.getElementById('btnConfirmNewYes');
    dom.btnPlayAgain = document.getElementById('btnPlayAgain');
    dom.settingsBestVal = document.getElementById('settingsBestVal');
    dom.btnLangCs = document.getElementById('btnLangCs');
    dom.btnLangEn = document.getElementById('btnLangEn');
    dom.btnToggleSound = document.getElementById('btnToggleSound');
    dom.soundTileText = document.getElementById('soundTileText');
    dom.btnToggleHaptics = document.getElementById('btnToggleHaptics');
    dom.hapticsTileText = document.getElementById('hapticsTileText');
    dom.finalScoreVal = document.getElementById('finalScoreVal');
    dom.finalBestVal = document.getElementById('finalBestVal');
    dom.newRecordBanner = document.getElementById('newRecordBanner');
    dom.themeUnlockedBanner = document.getElementById('themeUnlockedBanner');
  }

  // --- INICIALIZACE APLIKACE ---
  async function init() {
    cacheDom();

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

    const rawStats = await storageRead(Cfg.STORAGE_KEYS.STATS);
    if (rawStats) {
      try {
        const parsedStats = JSON.parse(rawStats);
        stats = Object.assign(stats, parsedStats);
      } catch (e) {}
    }

    applyTheme();
    applyTranslations();
    bindEvents();

    const rawState = await storageRead(Cfg.STORAGE_KEYS.STATE);
    const restored = Engine.restoreFromJSON(rawState);

    if (restored) {
      const st = Engine.getState();
      renderHud();
      renderArena();
      updatePauseButtonUI();

      if (st.isGameOver) {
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
