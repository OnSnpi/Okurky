window.Okurky = window.Okurky || {};

window.Okurky.Config = {
  STORAGE_KEYS: {
    STATE: 'okurky_state_v1',
    STATS: 'okurky_stats_v1',
    SETTINGS: 'okurky_settings_v1'
  },

  GAME: {
    MAX_AIR: 5,
    ROYAL_UNLOCK_SCORE: 30,
    CUSHION_RADIUS_RATIO: 0.068, // relativní k menší straně plochy
    JAR_RADIUS_RATIO: 0.078,
    BLAST_RANGE_RATIO: 0.56,     // dosah výdechu (v násobcích kratší strany plochy)
    BLAST_CONE_DEG: 24,          // tolerance úhlu zásahu (±24°)
    BASE_SPEED: 0.16,            // relativní rychlost pohybu / s
    BASE_ROT_SPEED: 1.75,        // rad/s
    TIMER_START_SCORE: 10,       // od 10 okurek mají sklenice časovač
    TELEPORT_START_SCORE: 24     // od 24 okurek se polštářek občas přemístí
  },

  // 4 varianty sklenic přesně podle nákresu dětí (vyvážené 2× za 2 body a 2× za 3 body)
  JAR_VARIANTS: [
    {
      id: 'classic2',
      pickles: 2,
      wRatio: 0.92,
      hRatio: 1.18
    },
    {
      id: 'wide3',
      pickles: 3,
      wRatio: 1.18,
      hRatio: 0.94
    },
    {
      id: 'square3',
      pickles: 3,
      wRatio: 1.14,
      hRatio: 1.12
    },
    {
      id: 'tall2',
      pickles: 2,
      wRatio: 0.80,
      hRatio: 1.32
    }
  ],

  I18N: {
    cs: {
      appTitle: 'Okurky',
      newGame: 'Nová hra',
      pause: 'Pauza',
      resume: 'Pokračovat',
      help: 'Návod',
      settings: 'Nastavení',
      helpTitle: 'Jak hrát Okurky',
      helpRule1: '💨 Oranžový prdící polštářek se sám pohybuje a otáčí po ploše.',
      helpRule2: '👆 Klepni kamkoli na plochu ve chvíli, kdy hrdlo polštářku míří na sklenici.',
      helpRule3: '🥒 Zásah rozbije sklenici a přičte 2 nebo 3 okurky podle jejího obsahu.',
      helpRule4: '🫧 Výstřel naprázdno ubere 1 vzduch z polštářku. Když dojde vzduch, hra končí!',
      helpRule5: '⚡ S rostoucím skóre se hra zrychluje, sklenic ubývá a objeví se jim odpočet.',
      gotIt: 'Rozumím!',
      settingsTitle: 'Nastavení',
      optSound: 'Zvuky (Web Audio)',
      optHaptics: 'Vibrace',
      optLang: 'Jazyk / Language',
      optRoyal: '👑 Royal motiv',
      royalLockedHint: 'Odemkne se při 30 sebraných okurkách',
      royalUnlockedHint: 'Zlatý královský režim je odemčen!',
      close: 'Zavřít',
      confirmNewTitle: 'Nová hra?',
      confirmNewBody: 'Rozehraná partie se ukončí a začneš od nuly. Pokračovat?',
      cancel: 'Zpět',
      startNew: 'Začít znovu',
      gameOverTitle: 'Došel vzduch!',
      finalScoreLabel: 'Sebrané okurky:',
      finalBestLabel: 'Rekord:',
      newRecord: '🎉 Nový rekord!',
      royalUnlocked: '👑 Odemkl jsi Royal motiv!',
      playAgain: 'Hrát znovu',
      statusReady: 'Zamiř hrdlem na sklenici a klepni!',
      statusPaused: 'Hra je pozastavena.',
      statusGameOver: 'Došel vzduch! Klepni na Nová hra.',
      statusHit: 'BUM! +{n} okurky v košíku!',
      statusMiss: 'Prd naprázdno! Zbývá vzduchu: {air}',
      statusJarExpired: 'Sklenice zmizela! Objevila se jinde.'
    },
    en: {
      appTitle: 'Pickles',
      newGame: 'New Game',
      pause: 'Pause',
      resume: 'Resume',
      help: 'How to Play',
      settings: 'Settings',
      helpTitle: 'How to Play Pickles',
      helpRule1: '💨 The orange whoopee cushion moves and spins around the board on its own.',
      helpRule2: '👆 Tap anywhere when the cushion nozzle points at a pickle jar.',
      helpRule3: '🥒 A hit smashes the jar and adds 2 or 3 pickles depending on its contents.',
      helpRule4: '🫧 Missing a shot costs 1 puff of air. Run out of air and the game ends!',
      helpRule5: '⚡ As your score grows, speed increases, fewer jars appear, and timers kick in.',
      gotIt: 'Got it!',
      settingsTitle: 'Settings',
      optSound: 'Sound Effects (Web Audio)',
      optHaptics: 'Haptics',
      optLang: 'Language / Jazyk',
      optRoyal: '👑 Royal Theme',
      royalLockedHint: 'Unlocks at 30 collected pickles',
      royalUnlockedHint: 'Golden Royal mode is unlocked!',
      close: 'Close',
      confirmNewTitle: 'New Game?',
      confirmNewBody: 'Current game progress will be reset. Continue?',
      cancel: 'Cancel',
      startNew: 'Start Over',
      gameOverTitle: 'Out of Air!',
      finalScoreLabel: 'Pickles collected:',
      finalBestLabel: 'Best score:',
      newRecord: '🎉 New High Score!',
      royalUnlocked: '👑 Royal Theme Unlocked!',
      playAgain: 'Play Again',
      statusReady: 'Aim the nozzle at a jar and tap!',
      statusPaused: 'Game paused.',
      statusGameOver: 'Out of air! Tap New Game to play again.',
      statusHit: 'POP! +{n} pickles collected!',
      statusMiss: 'Missed! Air left: {air}',
      statusJarExpired: 'A jar vanished and moved!'
    }
  }
};
