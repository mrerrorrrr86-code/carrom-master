(() => {
  'use strict';

  // =========================================================
  // CONSTANTS & BOARD GEOMETRY
  // =========================================================
  const BOARD_SIZE = 800;
  const CENTER = BOARD_SIZE / 2;
  const FRAME_SIZE = 62;
  const PLAY_MIN = FRAME_SIZE;
  const PLAY_MAX = BOARD_SIZE - FRAME_SIZE;
  const PLAY_SIZE = PLAY_MAX - PLAY_MIN;

  const POCKET_OFFSET = 25;
  const POCKET_RADIUS = 27.5;
  const POCKETS = [
    { x: PLAY_MIN + POCKET_OFFSET, y: PLAY_MIN + POCKET_OFFSET },
    { x: PLAY_MAX - POCKET_OFFSET, y: PLAY_MIN + POCKET_OFFSET },
    { x: PLAY_MIN + POCKET_OFFSET, y: PLAY_MAX - POCKET_OFFSET },
    { x: PLAY_MAX - POCKET_OFFSET, y: PLAY_MAX - POCKET_OFFSET }
  ];

  const COIN_R = 16;
  const STRIKER_R = 21.5;
  const COIN_MASS = 1.0;
  const STRIKER_MASS = 2.25;

  const BASELINE_MIN_X = 176;
  const BASELINE_MAX_X = 624;
  const P1_BASELINE_Y = 636;
  const P2_BASELINE_Y = 164;

  // Physics tuning
  const FIXED_DT = 1 / 60;
  const SUBSTEPS = 8;
  const RESTITUTION_COIN = 0.89;
  const RESTITUTION_WALL = 0.78;
  const LINEAR_FRICTION = 240; // px/s^2 base wood drag
  const VISCOUS_DRAG = 0.72;     // exponential smoothing
  const STOP_SPEED = 7.5;
  const MAX_PULL = 170;
  const MIN_PULL = 14;
  const MAX_LAUNCH_SPEED = 1480;

  // Scoring
  const COIN_POINTS = 10;
  const QUEEN_POINTS = 30;
  const FOUL_PENALTY = 10;
  const TOTAL_WHITE = 9;
  const TOTAL_BLACK = 9;
  const TOTAL_COINS = 19;

  // =========================================================
  // SOUND ENGINE (Web Audio API - 100% Free, Zero Assets)
  // =========================================================
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.platformMuted = false;
      try {
        const saved = localStorage.getItem('carrom_master_sound');
        if (saved === 'off') this.enabled = false;
      } catch (_) {
        // ignore storage errors
      }
      this.lastClickTime = 0;
      this.lastWallTime = 0;
    }

    isAudioEnabled() {
      return this.enabled && !this.platformMuted;
    }

    setPlatformMuted(muted) {
      this.platformMuted = Boolean(muted);
      if (this.ctx) {
        if (this.platformMuted && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        } else if (!this.platformMuted && this.enabled && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      }
    }

    unlock() {
      if (!this.isAudioEnabled()) return;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    toggle() {
      this.enabled = !this.enabled;
      try {
        localStorage.setItem('carrom_master_sound', this.enabled ? 'on' : 'off');
      } catch (_) {
        // ignore
      }
      if (this.enabled) {
        this.unlock();
        this.playUiClick();
      }
      return this.enabled;
    }

    playUiClick() {
      if (!this.isAudioEnabled() || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.05);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    }

    playShoot(powerRatio) {
      if (!this.isAudioEnabled() || !this.ctx) return;
      const now = this.ctx.currentTime;
      const vol = 0.14 + powerRatio * 0.24;

      // Woody flick thwack
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(220 + powerRatio * 120, now);
      osc.frequency.exponentialRampToValueAtTime(70, now + 0.09);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);

      // Crisp finger snap transient
      const bufSize = Math.floor(this.ctx.sampleRate * 0.03);
      const buffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.25));
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1400 + powerRatio * 700;
      filter.Q.value = 1.6;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.55, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      noise.start(now);
    }

    playCoinHit(intensity) {
      if (!this.isAudioEnabled() || !this.ctx) return;
      const now = this.ctx.currentTime;
      if (now - this.lastClickTime < 0.018) return;
      this.lastClickTime = now;

      const clamped = Math.min(1, Math.max(0.08, intensity));
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(980 + Math.random() * 140 + clamped * 320, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(2150 + Math.random() * 200, now);
      osc2.frequency.exponentialRampToValueAtTime(900, now + 0.028);

      gain.gain.setValueAtTime(clamped * 0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      osc2.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc2.start(now);
      osc.stop(now + 0.055);
      osc2.stop(now + 0.035);
    }

    playWallHit(intensity) {
      if (!this.isAudioEnabled() || !this.ctx) return;
      const now = this.ctx.currentTime;
      if (now - this.lastWallTime < 0.026) return;
      this.lastWallTime = now;

      const clamped = Math.min(1, Math.max(0.08, intensity));
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165 + clamped * 60, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.065);
      gain.gain.setValueAtTime(clamped * 0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.075);
    }

    playPocket(isQueen = false) {
      if (!this.isAudioEnabled() || !this.ctx) return;
      const now = this.ctx.currentTime;

      // Hollow pocket drop clack
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.14);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);

      // Subtle rewarding chime
      const notes = isQueen ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
      notes.forEach((freq, idx) => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = isQueen ? 'triangle' : 'sine';
        const start = now + 0.04 + idx * (isQueen ? 0.065 : 0.055);
        o.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(isQueen ? 0.11 : 0.07, start);
        g.gain.exponentialRampToValueAtTime(0.001, start + (isQueen ? 0.38 : 0.18));
        o.connect(g);
        g.connect(this.ctx.destination);
        o.start(start);
        o.stop(start + (isQueen ? 0.4 : 0.2));
      });
    }

    playFoul() {
      if (!this.isAudioEnabled() || !this.ctx) return;
      const now = this.ctx.currentTime;
      const freqs = [210, 155];
      freqs.forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 520;
        const t = now + idx * 0.14;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.11, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.19);
      });
    }

    playWin() {
      if (!this.isAudioEnabled() || !this.ctx) return;
      const now = this.ctx.currentTime;
      const melody = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      melody.forEach((freq, idx) => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'triangle';
        const t = now + idx * 0.1;
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.12, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        o.connect(g);
        g.connect(this.ctx.destination);
        o.start(t);
        o.stop(t + 0.58);
      });
    }
  }

  // =========================================================
  // DOM REFERENCES
  // =========================================================
  const dom = {
    homeScreen: document.getElementById('homeScreen'),
    gameScreen: document.getElementById('gameScreen'),
    tabTwoPlayer: document.getElementById('tabTwoPlayer'),
    tabFourPlayer: document.getElementById('tabFourPlayer'),
    p1InputLabel: document.getElementById('p1InputLabel'),
    p2InputLabel: document.getElementById('p2InputLabel'),
    p1NameInput: document.getElementById('p1NameInput'),
    p2NameInput: document.getElementById('p2NameInput'),
    p3NameInput: document.getElementById('p3NameInput'),
    p4NameInput: document.getElementById('p4NameInput'),
    p3InputGroup: document.getElementById('p3InputGroup'),
    p4InputGroup: document.getElementById('p4InputGroup'),
    startTwoPlayerBtn: document.getElementById('startTwoPlayerBtn'),
    startFourPlayerBtn: document.getElementById('startFourPlayerBtn'),
    startAiBtn: document.getElementById('startAiBtn'),
    startPracticeBtn: document.getElementById('startPracticeBtn'),
    aiEasyBtn: document.getElementById('aiEasyBtn'),
    aiMediumBtn: document.getElementById('aiMediumBtn'),
    aiHardBtn: document.getElementById('aiHardBtn'),
    rulesToggleBtn: document.getElementById('rulesToggleBtn'),
    homeSoundBtn: document.getElementById('homeSoundBtn'),

    rulesModal: document.getElementById('rulesModal'),
    closeRulesBtn: document.getElementById('closeRulesBtn'),
    gotItRulesBtn: document.getElementById('gotItRulesBtn'),

    homeBtn: document.getElementById('homeBtn'),
    modeBadge: document.getElementById('modeBadge'),
    turnBanner: document.getElementById('turnBanner'),
    turnDot: document.getElementById('turnDot'),
    turnText: document.getElementById('turnText'),
    soundBtn: document.getElementById('soundBtn'),
    soundBtnIcon: document.getElementById('soundBtnIcon'),
    pauseBtn: document.getElementById('pauseBtn'),
    restartBtn: document.getElementById('restartBtn'),

    p1Card: document.getElementById('p1Card'),
    p1NameDisplay: document.getElementById('p1NameDisplay'),
    p1RoleLabel: document.getElementById('p1RoleLabel'),
    p1Score: document.getElementById('p1Score'),
    p1LeftLabel: document.getElementById('p1LeftLabel'),
    p1Left: document.getElementById('p1Left'),
    p1Fouls: document.getElementById('p1Fouls'),
    p1QueenTag: document.getElementById('p1QueenTag'),
    p1Tray: document.getElementById('p1Tray'),

    p2Card: document.getElementById('p2Card'),
    p2NameDisplay: document.getElementById('p2NameDisplay'),
    p2RoleLabel: document.getElementById('p2RoleLabel'),
    p2Score: document.getElementById('p2Score'),
    p2Left: document.getElementById('p2Left'),
    p2Fouls: document.getElementById('p2Fouls'),
    p2QueenTag: document.getElementById('p2QueenTag'),
    p2Tray: document.getElementById('p2Tray'),

    whiteTeamRoster: document.getElementById('whiteTeamRoster'),
    blackTeamRoster: document.getElementById('blackTeamRoster'),
    chipSeat1: document.getElementById('chipSeat1'),
    chipSeat2: document.getElementById('chipSeat2'),
    chipSeat3: document.getElementById('chipSeat3'),
    chipSeat4: document.getElementById('chipSeat4'),
    seat1Name: document.getElementById('seat1Name'),
    seat2Name: document.getElementById('seat2Name'),
    seat3Name: document.getElementById('seat3Name'),
    seat4Name: document.getElementById('seat4Name'),

    practiceStats: document.getElementById('practiceStats'),
    practiceShots: document.getElementById('practiceShots'),
    practiceAccuracy: document.getElementById('practiceAccuracy'),
    practiceStreak: document.getElementById('practiceStreak'),
    practicePanel: document.getElementById('practicePanel'),
    practiceRemaining: document.getElementById('practiceRemaining'),
    practiceQueenStatus: document.getElementById('practiceQueenStatus'),
    practiceCurrentStreak: document.getElementById('practiceCurrentStreak'),
    practiceResetBtn: document.getElementById('practiceResetBtn'),

    boardFrameGrid: document.getElementById('boardFrameGrid'),
    canvasWrapper: document.getElementById('canvasWrapper'),
    canvas: document.getElementById('carromCanvas'),
    toastBanner: document.getElementById('toastBanner'),
    sliderTop: document.getElementById('sliderTop'),
    sliderRight: document.getElementById('sliderRight'),
    sliderBottom: document.getElementById('sliderBottom'),
    sliderLeft: document.getElementById('sliderLeft'),
    thumbTop: document.getElementById('thumbTop'),
    thumbRight: document.getElementById('thumbRight'),
    thumbBottom: document.getElementById('thumbBottom'),
    thumbLeft: document.getElementById('thumbLeft'),
    controlHint: document.getElementById('controlHint'),
    queenAlertBar: document.getElementById('queenAlertBar'),
    queenAlertText: document.getElementById('queenAlertText'),

    pauseModal: document.getElementById('pauseModal'),
    resumeBtn: document.getElementById('resumeBtn'),
    pauseRestartBtn: document.getElementById('pauseRestartBtn'),
    pauseHomeBtn: document.getElementById('pauseHomeBtn'),

    gameOverModal: document.getElementById('gameOverModal'),
    winnerEyebrow: document.getElementById('winnerEyebrow'),
    gameOverTitle: document.getElementById('gameOverTitle'),
    gameOverSubtitle: document.getElementById('gameOverSubtitle'),
    finalScoreboard: document.getElementById('finalScoreboard'),
    playAgainBtn: document.getElementById('playAgainBtn'),
    gameOverHomeBtn: document.getElementById('gameOverHomeBtn')
  };

  const ctx = dom.canvas.getContext('2d');
  const sound = new SoundEngine();

  // =========================================================
  // CRAZYGAMES SDK v3 (safe on CrazyGames, localhost and Vercel)
  // =========================================================
  const crazyGames = {
    ready: false,
    environment: 'uninitialized',
    gameplayActive: false,
    setGameplayActive(active) {
      const next = Boolean(active);
      if (!this.ready || this.environment !== 'crazygames' || this.gameplayActive === next) return;
      try {
        if (next) window.CrazyGames.SDK.game.gameplayStart();
        else window.CrazyGames.SDK.game.gameplayStop();
        this.gameplayActive = next;
      } catch (error) {
        console.warn('CrazyGames gameplay event unavailable:', error);
      }
    }
  };

  async function initializeCrazyGamesSDK() {
    if (!window.CrazyGames || !window.CrazyGames.SDK) return;
    try {
      await window.CrazyGames.SDK.init();
      crazyGames.environment = window.CrazyGames.SDK.environment || 'disabled';
      crazyGames.ready = crazyGames.environment === 'crazygames' || crazyGames.environment === 'local';

      if (crazyGames.ready) {
        const applySettings = (settings = {}) => {
          sound.setPlatformMuted(Boolean(settings.muteAudio));
        };
        applySettings(window.CrazyGames.SDK.game.settings || {});
        window.CrazyGames.SDK.game.addSettingsChangeListener(applySettings);
        // If the player starts before SDK initialization finishes, report it now.
        crazyGames.setGameplayActive(state.screen === 'game' && !state.paused && !state.gameOver);
      }

      // Menu is shown on startup, so gameplay begins only when a mode is selected.
      console.info('CrazyGames SDK environment:', crazyGames.environment);
    } catch (error) {
      // SDK failure must never prevent the game from working on other hosts.
      console.warn('CrazyGames SDK initialization skipped:', error);
    }
  }

  initializeCrazyGamesSDK();

  // =========================================================
  // GAME STATE
  // =========================================================
  const state = {
    screen: 'home', // 'home' | 'game'
    mode: '2p',     // '2p' | '4p' | 'ai' | 'practice'
    aiDifficulty: 'medium', // 'easy' | 'medium' | 'hard'
    aiTurn: null,   // { stage, timer, duration, startX, targetX, dirX, dirY, power }
    paused: false,
    gameOver: false,
    phase: 'aim',   // 'aim' | 'moving' | 'settling'
    currentPlayer: 1, // 2p: 1/2 | 4p: seat 1..4 (P1 Bottom, P2 Right, P3 Top, P4 Left)

    players: {
      1: { name: 'Player 1', color: 'white', score: 0, pocketed: [], fouls: 0, penaltyPoints: 0, bonusPoints: 0, hasQueen: false },
      2: { name: 'Player 2', color: 'black', score: 0, pocketed: [], fouls: 0, penaltyPoints: 0, bonusPoints: 0, hasQueen: false }
    },

    // Individual player names for 4-player seating (P1 Bottom, P2 Right, P3 Top, P4 Left)
    seatNames: {
      1: 'Player 1',
      2: 'Player 2',
      3: 'Player 3',
      4: 'Player 4'
    },

    practice: {
      shots: 0,
      scoringShots: 0,
      streak: 0,
      bestStreak: 0,
      pocketed: [],
      fouls: 0,
      penaltyPoints: 0,
      hasQueen: false
    },

    coins: [],
    sinkingCoins: [],
    particles: [],
    floatingTexts: [],

    // Two distinct strikers (one per player)
    strikers: {
      1: { id: 's1', owner: 1, x: CENTER, y: P1_BASELINE_Y, vx: 0, vy: 0, r: STRIKER_R, mass: STRIKER_MASS, pocketed: false },
      2: { id: 's2', owner: 2, x: CENTER, y: P2_BASELINE_Y, vx: 0, vy: 0, r: STRIKER_R, mass: STRIKER_MASS, pocketed: false }
    },
    activeStrikerOverlap: false,

    // Queen tracking
    queenState: 'board', // 'board' | 'pending_cover' | 'covered'
    queenPendingPlayer: null,

    // Per-turn shot tracking
    turnRecord: null,
    isFirstShotOfMatch: true,
    settleTimer: 0,

    // Aiming pointer state
    aim: {
      active: false,
      pointerId: null,
      pullX: 0,
      pullY: 0,
      dirX: 0,
      dirY: -1,
      power: 0,
      valid: false
    },

    // Timing & rendering
    dpr: 1,
    boardCanvas: null,
    lastFrameTime: 0,
    accumulator: 0,
    rafId: null,
    toastTimer: null,
    pulsePhase: 0,
    screenShake: 0
  };

  // =========================================================
  // OFF-SCREEN WOODEN BOARD RENDERER
  // =========================================================
  function createBoardCanvas() {
    const off = document.createElement('canvas');
    off.width = BOARD_SIZE;
    off.height = BOARD_SIZE;
    const b = off.getContext('2d');

    // Outer rounded rosewood frame
    b.save();
    roundRectPath(b, 0, 0, BOARD_SIZE, BOARD_SIZE, 36);
    b.clip();

    const frameGrad = b.createLinearGradient(0, 0, BOARD_SIZE, BOARD_SIZE);
    frameGrad.addColorStop(0, '#5a3019');
    frameGrad.addColorStop(0.28, '#3b1d0f');
    frameGrad.addColorStop(0.62, '#4a2513');
    frameGrad.addColorStop(1, '#28130a');
    b.fillStyle = frameGrad;
    b.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

    // Subtle horizontal & vertical wood grain on frame
    b.save();
    b.strokeStyle = 'rgba(255, 200, 140, 0.055)';
    b.lineWidth = 1.5;
    for (let i = 0; i < 90; i++) {
      const y = (i / 90) * BOARD_SIZE;
      b.beginPath();
      b.moveTo(0, y);
      b.bezierCurveTo(
        BOARD_SIZE * 0.33, y + Math.sin(i * 0.8) * 6,
        BOARD_SIZE * 0.66, y - Math.cos(i * 0.6) * 6,
        BOARD_SIZE, y
      );
      b.stroke();
    }
    b.strokeStyle = 'rgba(0, 0, 0, 0.14)';
    for (let i = 0; i < 50; i++) {
      const x = (i / 50) * BOARD_SIZE;
      b.beginPath();
      b.moveTo(x, 0);
      b.bezierCurveTo(
        x + Math.sin(i * 0.7) * 5, BOARD_SIZE * 0.35,
        x - Math.cos(i * 0.5) * 5, BOARD_SIZE * 0.7,
        x, BOARD_SIZE
      );
      b.stroke();
    }
    b.restore();

    // Outer frame bevel highlight
    roundRectPath(b, 3, 3, BOARD_SIZE - 6, BOARD_SIZE - 6, 33);
    b.strokeStyle = 'rgba(244, 210, 132, 0.35)';
    b.lineWidth = 3;
    b.stroke();

    // Brass decorative corner plates
    drawCornerBrass(b);

    // Side striker caddy slots on frame (left & right recessed holders)
    drawFrameCaddy(b, 31, CENTER, 'P2');
    drawFrameCaddy(b, BOARD_SIZE - 31, CENTER, 'P1');

    // Inner recessed bevel shadow around playfield
    b.fillStyle = '#1b0d07';
    roundRectPath(b, PLAY_MIN - 7, PLAY_MIN - 7, PLAY_SIZE + 14, PLAY_SIZE + 14, 18);
    b.fill();

    // Gold thin trim inside frame edge
    roundRectPath(b, PLAY_MIN - 3, PLAY_MIN - 3, PLAY_SIZE + 6, PLAY_SIZE + 6, 14);
    b.strokeStyle = 'rgba(220, 174, 88, 0.52)';
    b.lineWidth = 2;
    b.stroke();

    // Playing surface: warm honey-maple / birch wood
    b.save();
    roundRectPath(b, PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE, 12);
    b.clip();

    const surfaceGrad = b.createRadialGradient(CENTER, CENTER - 40, 40, CENTER, CENTER, 480);
    surfaceGrad.addColorStop(0, '#f4dfb8');
    surfaceGrad.addColorStop(0.55, '#e7c894');
    surfaceGrad.addColorStop(1, '#cfa467');
    b.fillStyle = surfaceGrad;
    b.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);

    // Subtle maple plank grain lines
    let seed = 42;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 120; i++) {
      const y = PLAY_MIN + (i / 120) * PLAY_SIZE;
      const alpha = 0.025 + rand() * 0.035;
      b.strokeStyle = rand() > 0.45 ? `rgba(128, 76, 30, ${alpha})` : `rgba(255, 245, 220, ${alpha})`;
      b.lineWidth = 1 + rand() * 2;
      b.beginPath();
      b.moveTo(PLAY_MIN, y);
      b.bezierCurveTo(
        PLAY_MIN + PLAY_SIZE * 0.3, y + (rand() - 0.5) * 14,
        PLAY_MIN + PLAY_SIZE * 0.7, y + (rand() - 0.5) * 14,
        PLAY_MAX, y + (rand() - 0.5) * 6
      );
      b.stroke();
    }

    // Center mandala / ornate carrom star
    drawCenterDesign(b);

    // Four diagonal foul arrows with crescent arcs
    drawDiagonalArrows(b);

    // Four baseline zones (bottom, top, left, right)
    drawBaselines(b);

    // Ambient shadow along inner playfield rim
    const insetShadow = b.createRadialGradient(CENTER, CENTER, PLAY_SIZE * 0.36, CENTER, CENTER, PLAY_SIZE * 0.72);
    insetShadow.addColorStop(0, 'rgba(60, 30, 10, 0)');
    insetShadow.addColorStop(1, 'rgba(54, 26, 8, 0.28)');
    b.fillStyle = insetShadow;
    b.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);

    // Slight top-left satin highlight sheen
    const sheen = b.createLinearGradient(PLAY_MIN, PLAY_MIN, PLAY_MAX, PLAY_MAX);
    sheen.addColorStop(0, 'rgba(255, 248, 225, 0.14)');
    sheen.addColorStop(0.42, 'rgba(255, 248, 225, 0)');
    sheen.addColorStop(1, 'rgba(65, 32, 10, 0.12)');
    b.fillStyle = sheen;
    b.fillRect(PLAY_MIN, PLAY_MIN, PLAY_SIZE, PLAY_SIZE);

    b.restore();

    // Four deep corner pockets (drawn over surface + slight recess into frame)
    POCKETS.forEach((p) => drawPocket(b, p.x, p.y));

    b.restore();
    return off;
  }

  function drawCornerBrass(b) {
    const corners = [
      { x: 0, y: 0, rot: 0 },
      { x: BOARD_SIZE, y: 0, rot: Math.PI / 2 },
      { x: BOARD_SIZE, y: BOARD_SIZE, rot: Math.PI },
      { x: 0, y: BOARD_SIZE, rot: -Math.PI / 2 }
    ];
    corners.forEach((c) => {
      b.save();
      b.translate(c.x, c.y);
      b.rotate(c.rot);
      b.fillStyle = 'rgba(224, 178, 86, 0.28)';
      b.strokeStyle = 'rgba(244, 210, 132, 0.52)';
      b.lineWidth = 2;
      b.beginPath();
      b.moveTo(10, 48);
      b.lineTo(10, 26);
      b.quadraticCurveTo(10, 10, 26, 10);
      b.lineTo(48, 10);
      b.lineTo(48, 20);
      b.lineTo(28, 20);
      b.quadraticCurveTo(20, 20, 20, 28);
      b.lineTo(20, 48);
      b.closePath();
      b.fill();
      b.stroke();

      // Corner rivets
      b.fillStyle = '#f4d284';
      [[15, 38], [38, 15]].forEach(([rx, ry]) => {
        b.beginPath();
        b.arc(rx, ry, 2.3, 0, Math.PI * 2);
        b.fill();
      });
      b.restore();
    });
  }

  function drawFrameCaddy(b, x, y, label) {
    b.save();
    b.fillStyle = 'rgba(18, 9, 4, 0.72)';
    b.strokeStyle = 'rgba(224, 178, 86, 0.34)';
    b.lineWidth = 1.5;
    b.beginPath();
    b.arc(x, y, 22, 0, Math.PI * 2);
    b.fill();
    b.stroke();

    b.fillStyle = 'rgba(244, 210, 132, 0.55)';
    b.font = 'bold 9px sans-serif';
    b.textAlign = 'center';
    b.textBaseline = 'middle';
    b.fillText(label, x, y);
    b.restore();
  }

  function drawCenterDesign(b) {
    b.save();
    b.translate(CENTER, CENTER);

    // Outer double circle enclosing coin rack
    b.strokeStyle = '#3b1d0f';
    b.lineWidth = 2.6;
    b.beginPath();
    b.arc(0, 0, 88, 0, Math.PI * 2);
    b.stroke();

    b.strokeStyle = 'rgba(162, 24, 34, 0.75)';
    b.lineWidth = 1.5;
    b.beginPath();
    b.arc(0, 0, 81, 0, Math.PI * 2);
    b.stroke();

    // Soft tinted interior disc
    const discGrad = b.createRadialGradient(0, 0, 10, 0, 0, 81);
    discGrad.addColorStop(0, 'rgba(162, 24, 34, 0.14)');
    discGrad.addColorStop(0.7, 'rgba(196, 140, 62, 0.1)');
    discGrad.addColorStop(1, 'rgba(60, 28, 12, 0.08)');
    b.fillStyle = discGrad;
    b.beginPath();
    b.arc(0, 0, 81, 0, Math.PI * 2);
    b.fill();

    // 8-point ornate compass rosette
    for (let i = 0; i < 8; i++) {
      b.save();
      b.rotate((i * Math.PI) / 4);
      const isMain = i % 2 === 0;
      const len = isMain ? 74 : 58;
      const halfW = isMain ? 12 : 9;

      // Dark half
      b.fillStyle = isMain ? '#2e160b' : '#5e3118';
      b.beginPath();
      b.moveTo(0, 0);
      b.lineTo(-halfW, -20);
      b.lineTo(0, -len);
      b.closePath();
      b.fill();

      // Crimson / Gold half
      b.fillStyle = isMain ? '#a41d29' : '#c28b3b';
      b.beginPath();
      b.moveTo(0, 0);
      b.lineTo(halfW, -20);
      b.lineTo(0, -len);
      b.closePath();
      b.fill();
      b.restore();
    }

    // Center Queen ring
    b.fillStyle = '#a41d29';
    b.strokeStyle = '#3b1d0f';
    b.lineWidth = 2.5;
    b.beginPath();
    b.arc(0, 0, COIN_R + 2.5, 0, Math.PI * 2);
    b.fill();
    b.stroke();

    b.strokeStyle = '#f2ce7e';
    b.lineWidth = 1.5;
    b.beginPath();
    b.arc(0, 0, COIN_R - 2.5, 0, Math.PI * 2);
    b.stroke();

    b.restore();
  }

  function drawDiagonalArrows(b) {
    const angles = [-Math.PI * 0.75, -Math.PI * 0.25, Math.PI * 0.25, Math.PI * 0.75];
    angles.forEach((angle) => {
      b.save();
      b.translate(CENTER, CENTER);
      b.rotate(angle);

      const startX = 114;
      const endX = 365;

      // Main diagonal shaft
      b.strokeStyle = '#3a1d10';
      b.lineWidth = 2.2;
      b.beginPath();
      b.moveTo(startX, 0);
      b.lineTo(endX, 0);
      b.stroke();

      // Decorative arrowhead near pocket
      b.fillStyle = '#3a1d10';
      b.beginPath();
      b.moveTo(endX + 6, 0);
      b.lineTo(endX - 11, -7);
      b.lineTo(endX - 6, 0);
      b.lineTo(endX - 11, 7);
      b.closePath();
      b.fill();

      // Decorative crescent arc near center end
      b.strokeStyle = '#8b1f29';
      b.lineWidth = 2.2;
      b.beginPath();
      b.arc(startX + 26, 0, 26, Math.PI * 0.65, Math.PI * 1.35);
      b.stroke();

      // Arc arrowheads
      [-1, 1].forEach((dir) => {
        const ax = startX + 26 + Math.cos(Math.PI + dir * 0.35 * Math.PI) * 26;
        const ay = Math.sin(Math.PI + dir * 0.35 * Math.PI) * 26;
        b.fillStyle = '#8b1f29';
        b.beginPath();
        b.arc(ax, ay, 3.2, 0, Math.PI * 2);
        b.fill();
      });

      b.restore();
    });
  }

  function drawBaselines(b) {
    // Bottom, Top, Left, Right
    const configs = [
      { cx: CENTER, cy: P1_BASELINE_Y, rot: 0, highlight: true },
      { cx: CENTER, cy: P2_BASELINE_Y, rot: Math.PI, highlight: true },
      { cx: 164, cy: CENTER, rot: Math.PI / 2, highlight: true },
      { cx: 636, cy: CENTER, rot: -Math.PI / 2, highlight: true }
    ];

    const halfLen = (BASELINE_MAX_X - BASELINE_MIN_X) / 2;
    const bandHalf = 16;

    configs.forEach((cfg) => {
      b.save();
      b.translate(cfg.cx, cfg.cy);
      b.rotate(cfg.rot);

      // Subtle ivory tint between baseline rails
      b.fillStyle = cfg.highlight ? 'rgba(255, 246, 224, 0.28)' : 'rgba(255, 246, 224, 0.16)';
      b.fillRect(-halfLen, -bandHalf, halfLen * 2, bandHalf * 2);

      // Outer thicker line
      b.strokeStyle = '#33190c';
      b.lineWidth = 3;
      b.beginPath();
      b.moveTo(-halfLen, bandHalf);
      b.lineTo(halfLen, bandHalf);
      b.stroke();

      // Inner thinner line
      b.lineWidth = 1.6;
      b.beginPath();
      b.moveTo(-halfLen, -bandHalf);
      b.lineTo(halfLen, -bandHalf);
      b.stroke();

      // Red end moons
      [-halfLen, halfLen].forEach((ex) => {
        b.fillStyle = '#b41e2b';
        b.strokeStyle = '#2d150a';
        b.lineWidth = 2.4;
        b.beginPath();
        b.arc(ex, 0, bandHalf, 0, Math.PI * 2);
        b.fill();
        b.stroke();

        b.strokeStyle = 'rgba(244, 210, 132, 0.6)';
        b.lineWidth = 1.2;
        b.beginPath();
        b.arc(ex, 0, bandHalf - 4.5, 0, Math.PI * 2);
        b.stroke();
      });

      b.restore();
    });
  }

  function drawPocket(b, x, y) {
    b.save();
    // Outer leather/wood lip ring
    const lipGrad = b.createRadialGradient(x, y, POCKET_RADIUS * 0.78, x, y, POCKET_RADIUS + 6);
    lipGrad.addColorStop(0, '#0a0503');
    lipGrad.addColorStop(0.75, '#2b1409');
    lipGrad.addColorStop(1, 'rgba(62, 31, 14, 0.25)');
    b.fillStyle = lipGrad;
    b.beginPath();
    b.arc(x, y, POCKET_RADIUS + 6, 0, Math.PI * 2);
    b.fill();

    // Deep pocket hole
    const holeGrad = b.createRadialGradient(x - 4, y - 4, 2, x, y, POCKET_RADIUS);
    holeGrad.addColorStop(0, '#1f140f');
    holeGrad.addColorStop(0.55, '#0b0705');
    holeGrad.addColorStop(1, '#020101');
    b.fillStyle = holeGrad;
    b.beginPath();
    b.arc(x, y, POCKET_RADIUS, 0, Math.PI * 2);
    b.fill();

    // Subtle rim highlight inside bottom curve
    b.strokeStyle = 'rgba(218, 174, 96, 0.22)';
    b.lineWidth = 1.5;
    b.beginPath();
    b.arc(x, y, POCKET_RADIUS - 0.5, 0, Math.PI * 2);
    b.stroke();
    b.restore();
  }

  function roundRectPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  // =========================================================
  // COIN ARRANGEMENT & RESET
  // =========================================================
  function createInitialCoins() {
    const coins = [];
    const s = 2 * COIN_R + 0.9; // tight non-overlapping hexagonal spacing

    // Center Queen
    coins.push({
      id: 'queen',
      type: 'queen',
      x: CENTER,
      y: CENTER,
      vx: 0,
      vy: 0,
      r: COIN_R,
      mass: COIN_MASS,
      pocketed: false
    });

    // Ring 1: 6 alternating coins (3 White, 3 Black)
    let wCount = 0;
    let bCount = 0;
    for (let i = 0; i < 6; i++) {
      const angle = (-90 + i * 60) * (Math.PI / 180);
      const isWhite = i % 2 === 0;
      const type = isWhite ? 'white' : 'black';
      const id = isWhite ? `w${++wCount}` : `b${++bCount}`;
      coins.push({
        id,
        type,
        x: CENTER + Math.cos(angle) * s,
        y: CENTER + Math.sin(angle) * s,
        vx: 0,
        vy: 0,
        r: COIN_R,
        mass: COIN_MASS,
        pocketed: false
      });
    }

    // Ring 2 corners: 6 White coins (radius = 2 * s)
    for (let i = 0; i < 6; i++) {
      const angle = (-90 + i * 60) * (Math.PI / 180);
      coins.push({
        id: `w${++wCount}`,
        type: 'white',
        x: CENTER + Math.cos(angle) * (2 * s),
        y: CENTER + Math.sin(angle) * (2 * s),
        vx: 0,
        vy: 0,
        r: COIN_R,
        mass: COIN_MASS,
        pocketed: false
      });
    }

    // Ring 2 edge midpoints: 6 Black coins (radius = sqrt(3) * s)
    for (let i = 0; i < 6; i++) {
      const angle = (-60 + i * 60) * (Math.PI / 180);
      coins.push({
        id: `b${++bCount}`,
        type: 'black',
        x: CENTER + Math.cos(angle) * (Math.sqrt(3) * s),
        y: CENTER + Math.sin(angle) * (Math.sqrt(3) * s),
        vx: 0,
        vy: 0,
        r: COIN_R,
        mass: COIN_MASS,
        pocketed: false
      });
    }

    return coins;
  }

  function findFreeSpotNearCenter(radius) {
    const activeBodies = getActiveCoins();
    const candidate = { x: CENTER, y: CENTER };
    if (!collidesAny(candidate.x, candidate.y, radius, activeBodies)) {
      return candidate;
    }
    for (let dist = radius * 1.4; dist < PLAY_SIZE * 0.4; dist += radius * 0.65) {
      const steps = Math.max(12, Math.floor((2 * Math.PI * dist) / (radius * 0.9)));
      for (let i = 0; i < steps; i++) {
        const angle = (i / steps) * Math.PI * 2;
        const cx = CENTER + Math.cos(angle) * dist;
        const cy = CENTER + Math.sin(angle) * dist;
        if (cx < PLAY_MIN + radius + 12 || cx > PLAY_MAX - radius - 12) continue;
        if (cy < PLAY_MIN + radius + 12 || cy > PLAY_MAX - radius - 12) continue;
        if (!collidesAny(cx, cy, radius, activeBodies)) {
          return { x: cx, y: cy };
        }
      }
    }
    return candidate;
  }

  function collidesAny(x, y, r, list, ignoreId = null) {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.pocketed || b.id === ignoreId) continue;
      const dx = x - b.x;
      const dy = y - b.y;
      const minD = r + b.r;
      if (dx * dx + dy * dy < minD * minD) return true;
    }
    return false;
  }

  function getSeatConfig(seat = state.currentPlayer) {
    if (state.mode === '4p') {
      if (seat === 1) return { seat: 1, team: 1, side: 'bottom', axis: 'x', fixed: P1_BASELINE_Y, label: 'Bottom' };
      if (seat === 2) return { seat: 2, team: 2, side: 'right', axis: 'y', fixed: 636, label: 'Right' };
      if (seat === 3) return { seat: 3, team: 1, side: 'top', axis: 'x', fixed: P2_BASELINE_Y, label: 'Top' };
      return { seat: 4, team: 2, side: 'left', axis: 'y', fixed: 164, label: 'Left' };
    }
    if (state.mode === 'practice' || seat === 1) {
      return { seat: 1, team: 1, side: 'bottom', axis: 'x', fixed: P1_BASELINE_Y, label: 'Bottom' };
    }
    return { seat: 2, team: 2, side: 'top', axis: 'x', fixed: P2_BASELINE_Y, label: 'Top' };
  }

  function getActiveTeamId() {
    return getSeatConfig().team;
  }

  function getActivePlayerName() {
    return state.mode === '4p'
      ? state.seatNames[state.currentPlayer]
      : state.players[getActiveTeamId()].name;
  }

  function getNextSeat() {
    if (state.mode === '4p') return (state.currentPlayer % 4) + 1;
    if (state.mode === 'practice') return 1;
    return state.currentPlayer === 1 ? 2 : 1;
  }

  function findClearBaselinePos(preferredPos, cfg) {
    const coins = getActiveCoins();
    const clamped = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, preferredPos));
    const check = (pos) => {
      const cx = cfg.axis === 'x' ? pos : cfg.fixed;
      const cy = cfg.axis === 'x' ? cfg.fixed : pos;
      return !collidesAny(cx, cy, STRIKER_R, coins);
    };
    if (check(clamped)) return clamped;

    for (let offset = 6; offset <= BASELINE_MAX_X - BASELINE_MIN_X; offset += 6) {
      const lo = clamped - offset;
      if (lo >= BASELINE_MIN_X && check(lo)) return lo;
      const hi = clamped + offset;
      if (hi <= BASELINE_MAX_X && check(hi)) return hi;
    }
    return clamped;
  }

  function getActiveStriker() {
    return state.mode === 'practice' ? state.strikers[1] : state.strikers[getActiveTeamId()];
  }

  function getActiveBaselineY() {
    return getSeatConfig().fixed;
  }

  function getActiveCoins() {
    return state.coins.filter((c) => !c.pocketed);
  }

  function countCoinsOnBoard(type) {
    let count = 0;
    for (const c of state.coins) {
      if (!c.pocketed && c.type === type) count++;
    }
    return count;
  }

  function updateOverlapState() {
    const s = getActiveStriker();
    state.activeStrikerOverlap = collidesAny(s.x, s.y, s.r, getActiveCoins());
  }

  function placeActiveStrikerForTurn() {
    const cfg = getSeatConfig();
    const s = getActiveStriker();
    const pos = findClearBaselinePos(CENTER, cfg);
    s.x = cfg.axis === 'x' ? pos : cfg.fixed;
    s.y = cfg.axis === 'x' ? cfg.fixed : pos;
    s.vx = 0;
    s.vy = 0;
    s.pocketed = false;

    // Park the inactive team's striker cleanly off-playfield inside frame caddy
    const otherTeam = cfg.team === 1 ? 2 : 1;
    const other = state.strikers[otherTeam];
    other.vx = 0;
    other.vy = 0;
    other.pocketed = false;
    other.x = CENTER;
    other.y = otherTeam === 1 ? P1_BASELINE_Y : P2_BASELINE_Y;

    updateOverlapState();
    syncSliderFromStriker();
  }

  const sideSliders = {
    top: { el: dom.sliderTop, thumb: dom.thumbTop, axis: 'x' },
    right: { el: dom.sliderRight, thumb: dom.thumbRight, axis: 'y' },
    bottom: { el: dom.sliderBottom, thumb: dom.thumbBottom, axis: 'x' },
    left: { el: dom.sliderLeft, thumb: dom.thumbLeft, axis: 'y' }
  };

  function syncSliderFromStriker() {
    const cfg = getSeatConfig();
    const s = getActiveStriker();
    const val = cfg.axis === 'x' ? s.x : s.y;
    const ratio = Math.max(0, Math.min(1, (val - BASELINE_MIN_X) / (BASELINE_MAX_X - BASELINE_MIN_X)));
    const sliderObj = sideSliders[cfg.side];
    if (!sliderObj) return;

    const ariaVal = String(Math.round(ratio * 1000));
    sliderObj.el.setAttribute('aria-valuenow', ariaVal);
    if (sliderObj.axis === 'x') {
      sliderObj.thumb.style.left = `calc(14px + (100% - 28px) * ${ratio})`;
      sliderObj.thumb.style.top = '50%';
    } else {
      sliderObj.thumb.style.top = `calc(14px + (100% - 28px) * ${ratio})`;
      sliderObj.thumb.style.left = '50%';
    }
  }

  function isAiTurn() {
    return state.mode === 'ai' && state.currentPlayer === 2 && !state.gameOver;
  }

  function updateSideSlidersState() {
    const activeSide = getSeatConfig().side;
    const canSlide =
      state.screen === 'game' &&
      state.phase === 'aim' &&
      !state.paused &&
      !state.gameOver &&
      !isAiTurn();
    Object.keys(sideSliders).forEach((side) => {
      const isActive = canSlide && side === activeSide;
      const obj = sideSliders[side];
      obj.el.classList.toggle('active', isActive);
      obj.el.setAttribute('aria-disabled', String(!isActive));
      if (!isActive) obj.el.classList.remove('dragging');
    });
  }

  function setStrikerFromAxisPos(targetPos) {
    if (state.phase !== 'aim' || state.paused || state.gameOver) return;
    const cfg = getSeatConfig();
    const s = getActiveStriker();
    const clamped = Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, targetPos));
    if (cfg.axis === 'x') {
      s.x = clamped;
      s.y = cfg.fixed;
    } else {
      s.x = cfg.fixed;
      s.y = clamped;
    }
    updateOverlapState();
    syncSliderFromStriker();
  }

  // =========================================================
  // MATCH LIFECYCLE
  // =========================================================
  function startGame(mode) {
    sound.unlock();
    sound.playUiClick();

    state.mode = mode;
    state.screen = 'game';
    state.paused = false;
    crazyGames.setGameplayActive(true);
    state.gameOver = false;
    state.phase = 'aim';
    state.currentPlayer = 1;
    state.isFirstShotOfMatch = true;
    state.settleTimer = 0;
    state.screenShake = 0;

    const p1Name = (dom.p1NameInput.value || '').trim() || 'Player 1';
    const p2Name = (dom.p2NameInput.value || '').trim() || 'Player 2';
    const p3Name = (dom.p3NameInput.value || '').trim() || 'Player 3';
    const p4Name = (dom.p4NameInput.value || '').trim() || 'Player 4';

    state.seatNames = {
      1: p1Name,
      2: p2Name,
      3: p3Name,
      4: p4Name
    };

    state.players[1] = {
      name: mode === '4p' ? 'Team White' : p1Name,
      color: 'white',
      score: 0,
      pocketed: [],
      fouls: 0,
      penaltyPoints: 0,
      bonusPoints: 0,
      hasQueen: false
    };
    state.players[2] = {
      name: mode === '4p' ? 'Team Black' : mode === 'ai' ? `AI Bot (${capitalize(state.aiDifficulty)})` : p2Name,
      color: 'black',
      score: 0,
      pocketed: [],
      fouls: 0,
      penaltyPoints: 0,
      bonusPoints: 0,
      hasQueen: false
    };

    state.aiTurn = null;

    state.practice = {
      shots: 0,
      scoringShots: 0,
      streak: 0,
      bestStreak: 0,
      pocketed: [],
      fouls: 0,
      penaltyPoints: 0,
      hasQueen: false
    };

    state.queenState = 'board';
    state.queenPendingPlayer = null;
    state.coins = createInitialCoins();
    state.sinkingCoins = [];
    state.particles = [];
    state.floatingTexts = [];
    state.aim.active = false;
    state.aim.valid = false;
    state.turnRecord = null;

    dom.homeScreen.classList.remove('active');
    dom.gameScreen.classList.add('active');
    dom.pauseModal.hidden = true;
    dom.gameOverModal.hidden = true;
    dom.rulesModal.hidden = true;

    // Configure HUD & board slider layout for mode
    dom.boardFrameGrid.className = `board-frame-grid mode-${mode}`;
    if (mode === 'practice') {
      dom.modeBadge.textContent = 'Practice Mode';
      dom.p1RoleLabel.innerHTML = '<span class="coin-dot queen"></span> Any Coin (+10)';
      dom.p1LeftLabel.textContent = 'Left';
      dom.p2Card.hidden = true;
      dom.practicePanel.hidden = false;
      dom.practiceStats.hidden = false;
      dom.whiteTeamRoster.hidden = true;
      dom.blackTeamRoster.hidden = true;
    } else if (mode === '4p') {
      dom.modeBadge.textContent = '4 Player (2v2)';
      dom.p1RoleLabel.innerHTML = '<span class="coin-dot white"></span> White Team (P1 &amp; P3)';
      dom.p2RoleLabel.innerHTML = '<span class="coin-dot black"></span> Black Team (P2 &amp; P4)';
      dom.p1LeftLabel.textContent = 'Left';
      dom.p2Card.hidden = false;
      dom.practicePanel.hidden = true;
      dom.practiceStats.hidden = true;
      dom.whiteTeamRoster.hidden = false;
      dom.blackTeamRoster.hidden = false;
      dom.seat1Name.textContent = p1Name;
      dom.seat2Name.textContent = p2Name;
      dom.seat3Name.textContent = p3Name;
      dom.seat4Name.textContent = p4Name;
    } else if (mode === 'ai') {
      dom.modeBadge.textContent = `vs AI (${capitalize(state.aiDifficulty)})`;
      dom.p1RoleLabel.innerHTML = '<span class="coin-dot white"></span> You (White)';
      dom.p2RoleLabel.innerHTML = '<span class="coin-dot black"></span> Computer (Black)';
      dom.p1LeftLabel.textContent = 'Left';
      dom.p2Card.hidden = false;
      dom.practicePanel.hidden = true;
      dom.practiceStats.hidden = true;
      dom.whiteTeamRoster.hidden = true;
      dom.blackTeamRoster.hidden = true;
    } else {
      dom.modeBadge.textContent = 'Local 2 Player';
      dom.p1RoleLabel.innerHTML = '<span class="coin-dot white"></span> White Coins';
      dom.p2RoleLabel.innerHTML = '<span class="coin-dot black"></span> Black Coins';
      dom.p1LeftLabel.textContent = 'Left';
      dom.p2Card.hidden = false;
      dom.practicePanel.hidden = true;
      dom.practiceStats.hidden = true;
      dom.whiteTeamRoster.hidden = true;
      dom.blackTeamRoster.hidden = true;
    }

    placeActiveStrikerForTurn();
    recalculateScores();
    updateHUD();
    const firstToast =
      mode === 'practice'
        ? 'Practice Rack Ready!'
        : mode === '4p'
        ? `${p1Name} (Bottom) Breaks First!`
        : `${p1Name} Breaks First!`;
    showToast(firstToast);
    resizeCanvas();
  }

  function goHome() {
    sound.playUiClick();
    state.paused = false;
    state.aim.active = false;
    state.aiTurn = null;
    state.screen = 'home';
    crazyGames.setGameplayActive(false);
    dom.pauseModal.hidden = true;
    dom.gameOverModal.hidden = true;
    dom.gameScreen.classList.remove('active');
    dom.homeScreen.classList.add('active');
    updateSideSlidersState();
  }

  function togglePause() {
    if (state.screen !== 'game' || state.gameOver) return;
    sound.playUiClick();
    state.paused = !state.paused;
    crazyGames.setGameplayActive(!state.paused);
    state.aim.active = false;
    dom.pauseModal.hidden = !state.paused;
    updateSideSlidersState();
  }

  function returnCoinToBoard(type) {
    // Prefer restoring an already-pocketed coin of the exact type
    const target = state.coins.find((c) => c.pocketed && c.type === type);
    if (!target) return false;
    const spot = findFreeSpotNearCenter(COIN_R);
    target.pocketed = false;
    target.x = spot.x;
    target.y = spot.y;
    target.vx = 0;
    target.vy = 0;
    spawnBurst(spot.x, spot.y, type === 'queen' ? '#ff6472' : '#f4d284', 12);
    return true;
  }

  function recalculateScores() {
    if (state.mode === 'practice') {
      const p = state.practice;
      const coinPts = p.pocketed.length * COIN_POINTS;
      const queenPts = p.hasQueen ? QUEEN_POINTS : 0;
      state.players[1].score = Math.max(0, coinPts + queenPts - p.penaltyPoints);
    } else {
      [1, 2].forEach((pid) => {
        const pl = state.players[pid];
        const coinPts = pl.pocketed.length * COIN_POINTS;
        const queenPts = pl.hasQueen ? QUEEN_POINTS : 0;
        pl.score = Math.max(0, coinPts + queenPts + pl.bonusPoints - pl.penaltyPoints);
      });
    }
  }

  // =========================================================
  // SHOOTING & TURN RESOLUTION
  // =========================================================
  function fireStriker() {
    if (!state.aim.valid || state.phase !== 'aim' || state.paused || state.gameOver) return;
    updateOverlapState();
    if (state.activeStrikerOverlap) {
      showToast('Slide striker to a clear spot!', 'foul');
      sound.playFoul();
      return;
    }

    const s = getActiveStriker();
    const power = state.aim.power;
    const speed = power * MAX_LAUNCH_SPEED;
    s.vx = state.aim.dirX * speed;
    s.vy = state.aim.dirY * speed;

    const activeTeam = getActiveTeamId();
    state.turnRecord = {
      player: activeTeam,
      seat: state.currentPlayer,
      pocketedTypes: [],
      strikerPocketed: false,
      startedWithPendingQueen: state.queenState === 'pending_cover' && state.queenPendingPlayer === activeTeam
    };

    if (state.mode === 'practice') {
      state.practice.shots++;
    }

    state.isFirstShotOfMatch = false;
    state.phase = 'moving';
    state.settleTimer = 0;
    state.aim.active = false;
    state.aim.valid = false;
    updateSideSlidersState();

    sound.playShoot(power);
    spawnBurst(s.x - state.aim.dirX * s.r * 0.6, s.y - state.aim.dirY * s.r * 0.6, '#f6d488', 7);
    updateHUD();
  }

  function resolveTurn() {
    state.aiTurn = null;
    const rec = state.turnRecord;
    if (!rec) {
      state.phase = 'aim';
      placeActiveStrikerForTurn();
      updateSideSlidersState();
      updateHUD();
      return;
    }

    if (state.mode === 'practice') {
      resolvePracticeTurn(rec);
    } else {
      resolveTwoPlayerTurn(rec);
    }

    state.turnRecord = null;
  }

  function resolvePracticeTurn(rec) {
    const p = state.practice;
    const pocketedQueen = rec.pocketedTypes.includes('queen');
    const regularCount = rec.pocketedTypes.filter((t) => t !== 'queen').length;

    if (rec.strikerPocketed) {
      p.fouls++;
      p.penaltyPoints += FOUL_PENALTY;
      p.streak = 0;
      sound.playFoul();
      showToast(`STRIKER FOUL! -${FOUL_PENALTY} pts`, 'foul');
      addFloatingText(CENTER, P1_BASELINE_Y - 60, `FOUL -${FOUL_PENALTY}`, '#ff808b');

      // If queen was pocketed on a foul shot, return it to center for fairness
      if (pocketedQueen) {
        returnCoinToBoard('queen');
        p.hasQueen = false;
        state.queenState = 'board';
      }
      syncPracticeFromBoard();
    } else {
      syncPracticeFromBoard();
      if (rec.pocketedTypes.length > 0) {
        p.scoringShots++;
        p.streak++;
        if (p.streak > p.bestStreak) p.bestStreak = p.streak;
        if (pocketedQueen) {
          state.queenState = 'covered';
          p.hasQueen = true;
          sound.playPocket(true);
          showToast(`QUEEN POCKETED! +${QUEEN_POINTS}`, 'queen');
        } else {
          showToast(regularCount > 1 ? `DOUBLE POCKET! +${regularCount * COIN_POINTS}` : `Nice Shot! +${COIN_POINTS}`);
        }
      } else {
        p.streak = 0;
      }
    }

    recalculateScores();

    const remainingTotal = getActiveCoins().length;
    if (remainingTotal === 0) {
      finishPracticeGame();
      return;
    }

    state.phase = 'aim';
    placeActiveStrikerForTurn();
    updateSideSlidersState();
    updateHUD();
  }

  function syncPracticeFromBoard() {
    const p = state.practice;
    p.pocketed = state.coins.filter((c) => c.pocketed && c.type !== 'queen').map((c) => c.type);
    const queenCoin = state.coins.find((c) => c.type === 'queen');
    p.hasQueen = Boolean(queenCoin && queenCoin.pocketed);
    state.queenState = p.hasQueen ? 'covered' : 'board';
  }

  function resolveTwoPlayerTurn(rec) {
    const pid = rec.player;
    const oppId = pid === 1 ? 2 : 1;
    const player = state.players[pid];
    const opp = state.players[oppId];
    const ownColor = player.color;
    const oppColor = opp.color;

    const ownPocketedThisShot = rec.pocketedTypes.filter((t) => t === ownColor).length;
    const oppPocketedThisShot = rec.pocketedTypes.filter((t) => t === oppColor).length;
    const queenPocketedThisShot = rec.pocketedTypes.includes('queen');

    let keepTurn = false;
    let message = '';
    let toastKind = '';

    // 1. Handle striker foul first (highest priority)
    if (rec.strikerPocketed) {
      player.fouls++;
      player.penaltyPoints += FOUL_PENALTY;
      sound.playFoul();
      const seatCfg = getSeatConfig(rec.seat || state.currentPlayer);
      const fx = seatCfg.axis === 'x' ? CENTER : seatCfg.fixed + (seatCfg.side === 'right' ? -60 : 60);
      const fy = seatCfg.axis === 'x' ? seatCfg.fixed + (seatCfg.side === 'bottom' ? -55 : 55) : CENTER;
      addFloatingText(fx, fy, `FOUL -${FOUL_PENALTY}`, '#ff808b');

      // Return Queen if pocketed this shot OR pending cover
      if (queenPocketedThisShot || rec.startedWithPendingQueen) {
        returnCoinToBoard('queen');
        state.queenState = 'board';
        state.queenPendingPlayer = null;
        player.hasQueen = false;
        opp.hasQueen = false;
        message = 'STRIKER FOUL! Queen returned to center!';
      } else {
        message = `STRIKER FOUL! -${FOUL_PENALTY} pts`;
      }

      // Return 1 previously pocketed own coin to center as foul penalty
      if (returnCoinToBoard(ownColor)) {
        message += ' (1 coin returned)';
      }

      toastKind = 'foul';
      keepTurn = false;
    } else {
      // 2. No striker foul: handle Queen rules cleanly
      if (queenPocketedThisShot) {
        if (ownPocketedThisShot > 0) {
          // Covered in the exact same shot!
          state.queenState = 'covered';
          state.queenPendingPlayer = null;
          player.hasQueen = true;
          keepTurn = true;
          toastKind = 'queen';
          message = `QUEEN COVERED! +${QUEEN_POINTS} Bonus!`;
          sound.playPocket(true);
        } else {
          // Must cover on the very next turn!
          state.queenState = 'pending_cover';
          state.queenPendingPlayer = pid;
          keepTurn = true;
          toastKind = 'queen';
          message = `${player.name}: Queen pocketed! Cover it now!`;
          sound.playPocket(true);
        }
      } else if (rec.startedWithPendingQueen) {
        if (ownPocketedThisShot > 0) {
          state.queenState = 'covered';
          state.queenPendingPlayer = null;
          player.hasQueen = true;
          keepTurn = true;
          toastKind = 'queen';
          message = `QUEEN COVERED! +${QUEEN_POINTS} Bonus!`;
          sound.playPocket(true);
        } else {
          // Failed to cover Queen → returns to center & turn switches
          returnCoinToBoard('queen');
          state.queenState = 'board';
          state.queenPendingPlayer = null;
          toastKind = 'foul';
          message = 'Queen not covered! Returned to center.';
          sound.playFoul();
          keepTurn = false;
        }
      } else if (ownPocketedThisShot > 0) {
        keepTurn = true;
        if (oppPocketedThisShot > 0) {
          message = `${player.name} pocketed both! Extra turn!`;
        } else {
          message = ownPocketedThisShot > 1 ? `DOUBLE SHOT! Go again!` : `Nice shot! Keep your turn!`;
        }
      } else if (oppPocketedThisShot > 0) {
        keepTurn = false;
        message = `Pocketed ${opp.name}'s coin! Turn switches.`;
      } else {
        keepTurn = false;
      }

      // 3. Cannot clear your final coin while Queen is still on the board!
      const ownLeftNow = countCoinsOnBoard(ownColor);
      if (ownLeftNow === 0 && state.queenState === 'board') {
        returnCoinToBoard(ownColor);
        player.fouls++;
        player.penaltyPoints += FOUL_PENALTY;
        toastKind = 'foul';
        message = 'Pocket the Queen before your last coin! (1 coin returned)';
        sound.playFoul();
        keepTurn = false;
      }
    }

    // Re-sync pocketed trays strictly from actual board state (single source of truth!)
    syncPlayersFromBoard();
    recalculateScores();

    // 4. Check win condition (player cleared all own coins and Queen is NOT on board / pending)
    const p1Left = countCoinsOnBoard('white');
    const p2Left = countCoinsOnBoard('black');

    if (state.queenState === 'covered') {
      if (p1Left === 0) {
        finishTwoPlayerGame(1, p2Left);
        return;
      }
      if (p2Left === 0) {
        finishTwoPlayerGame(2, p1Left);
        return;
      }
    }

    // Switch player if needed
    if (!keepTurn) {
      state.currentPlayer = getNextSeat();
    }

    state.phase = 'aim';
    placeActiveStrikerForTurn();
    updateSideSlidersState();
    updateHUD();

    const nextSeatCfg = getSeatConfig();
    const nextLabel =
      state.mode === '4p'
        ? `${getActivePlayerName()} (${nextSeatCfg.label})'s Turn`
        : `${getActivePlayerName()}'s Turn`;

    if (message) {
      showToast(message, toastKind);
    } else if (!keepTurn) {
      showToast(nextLabel);
    }

    scheduleAiTurnIfNeeded();
  }

  // =========================================================
  // AI OPPONENT ENGINE (Easy / Medium / Hard)
  // =========================================================
  function capitalize(str) {
    return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
  }

  function pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function countPathBlockers(x1, y1, x2, y2, radius, ignoreIds) {
    const coins = getActiveCoins();
    let blockers = 0;
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i];
      if (ignoreIds.includes(c.id)) continue;
      const dist = pointToSegmentDist(c.x, c.y, x1, y1, x2, y2);
      if (dist < radius + c.r - 1.2) blockers++;
    }
    return blockers;
  }

  function computeAiShot() {
    const diff = state.aiDifficulty;
    const jitterAngle = diff === 'hard' ? 0.015 : diff === 'medium' ? 0.05 : 0.135;
    const powerVariance = diff === 'hard' ? 0.04 : diff === 'medium' ? 0.09 : 0.16;

    const coins = getActiveCoins();
    const blackCoins = coins.filter((c) => c.type === 'black');
    const queenCoin = coins.find((c) => c.type === 'queen');
    const mustCoverQueen = state.queenState === 'pending_cover' && state.queenPendingPlayer === 2;

    // Candidate target coins
    const targets = [];
    if (mustCoverQueen) {
      blackCoins.forEach((c) => targets.push({ coin: c, priority: 1.5 }));
    } else {
      blackCoins.forEach((c) => targets.push({ coin: c, priority: 1.0 }));
      if (queenCoin && state.queenState === 'board') {
        // High priority when Queen is available (especially near end of game)
        targets.push({ coin: queenCoin, priority: blackCoins.length <= 2 ? 1.85 : 1.32 });
      }
    }

    const strikerY = P2_BASELINE_Y;
    const sampleXs = [];
    for (let x = BASELINE_MIN_X + 8; x <= BASELINE_MAX_X - 8; x += 28) {
      if (!collidesAny(x, strikerY, STRIKER_R + 1, coins)) {
        sampleXs.push(x);
      }
    }
    if (sampleXs.length === 0) {
      sampleXs.push(findClearBaselinePos(CENTER, getSeatConfig(2)));
    }

    let bestShot = null;
    let bestScore = -Infinity;

    // 1. Evaluate clean ghost-ball pocket cuts
    for (const target of targets) {
      const c = target.coin;
      for (const pocket of POCKETS) {
        const cpx = pocket.x - c.x;
        const cpy = pocket.y - c.y;
        const cpDist = Math.hypot(cpx, cpy);
        if (cpDist < 10) continue;

        const ux = cpx / cpDist;
        const uy = cpy / cpDist;

        // Ideal striker center at impact
        const gx = c.x - ux * (STRIKER_R + c.r);
        const gy = c.y - uy * (STRIKER_R + c.r);

        // Skip if ghost point sits outside playing surface
        if (gx < PLAY_MIN + STRIKER_R || gx > PLAY_MAX - STRIKER_R) continue;
        if (gy < PLAY_MIN + STRIKER_R || gy > PLAY_MAX - STRIKER_R) continue;

        const coinBlockers = countPathBlockers(c.x, c.y, pocket.x, pocket.y, c.r, [c.id]);
        if (coinBlockers > (diff === 'easy' ? 1 : 0)) continue;

        for (const sx of sampleXs) {
          const sgx = gx - sx;
          const sgy = gy - strikerY;
          const sgDist = Math.hypot(sgx, sgy);
          if (sgDist < 24) continue;

          const dirX = sgx / sgDist;
          const dirY = sgy / sgDist;

          // Ensure striker hits coin forward toward pocket (avoid thin/back cuts)
          const cutDot = dirX * ux + dirY * uy;
          if (cutDot < 0.36) continue;

          const strikerBlockers = countPathBlockers(sx, strikerY, gx, gy, STRIKER_R, [c.id]);
          if (strikerBlockers > 0) continue;

          // Avoid straight self-foul lines toward pockets
          let foulRisk = 0;
          for (const fp of POCKETS) {
            const pDist = pointToSegmentDist(fp.x, fp.y, sx, strikerY, sx + dirX * 900, strikerY + dirY * 900);
            if (pDist < POCKET_RADIUS * 0.92 && fp.y > strikerY) {
              foulRisk += 0.35;
            }
          }

          const totalDist = sgDist + cpDist * 1.15;
          const baseScore =
            target.priority * 100 +
            cutDot * 65 -
            totalDist * 0.08 -
            coinBlockers * 48 -
            foulRisk * 40;

          if (baseScore > bestScore) {
            bestScore = baseScore;
            const idealPower = Math.max(0.22, Math.min(0.92, (0.2 + totalDist / 940) / Math.max(0.58, cutDot)));
            bestShot = {
              targetX: sx,
              dirX,
              dirY,
              power: idealPower
            };
          }
        }
      }
    }

    // 2. Fallback: direct hit on closest legal target coin (e.g., break or crowded board)
    if (!bestShot && targets.length > 0) {
      let bestFallback = -Infinity;
      for (const target of targets) {
        const c = target.coin;
        for (const sx of sampleXs) {
          const dx = c.x - sx;
          const dy = c.y - strikerY;
          const dist = Math.hypot(dx, dy);
          if (dist < 28) continue;
          const blockers = countPathBlockers(sx, strikerY, c.x, c.y, STRIKER_R * 0.85, [c.id]);
          const sc = target.priority * 50 - dist * 0.08 - blockers * 22;
          if (sc > bestFallback) {
            bestFallback = sc;
            bestShot = {
              targetX: sx,
              dirX: dx / dist,
              dirY: dy / dist,
              power: Math.max(0.42, Math.min(0.86, 0.38 + dist / 950))
            };
          }
        }
      }
    }

    if (!bestShot) {
      bestShot = {
        targetX: sampleXs[Math.floor(sampleXs.length / 2)],
        dirX: 0,
        dirY: 1,
        power: 0.72
      };
    }

    // Apply calibrated difficulty imperfection
    const angle = Math.atan2(bestShot.dirY, bestShot.dirX) + (Math.random() * 2 - 1) * jitterAngle;
    const power = Math.max(
      0.18,
      Math.min(0.96, bestShot.power + (Math.random() * 2 - 1) * powerVariance)
    );

    return {
      targetX: Math.max(BASELINE_MIN_X, Math.min(BASELINE_MAX_X, bestShot.targetX)),
      dirX: Math.cos(angle),
      dirY: Math.sin(angle),
      power
    };
  }

  function scheduleAiTurnIfNeeded() {
    if (!isAiTurn() || state.phase !== 'aim' || state.gameOver) {
      state.aiTurn = null;
      return;
    }
    const s = getActiveStriker();
    state.aiTurn = {
      stage: 'think',
      timer: 0,
      duration: 0.55,
      startX: s.x,
      targetX: s.x,
      dirX: 0,
      dirY: 1,
      power: 0.5
    };
    updateSideSlidersState();
  }

  function updateAiTurn(dt) {
    if (!state.aiTurn || !isAiTurn() || state.phase !== 'aim' || state.paused || state.gameOver) {
      return;
    }

    const ai = state.aiTurn;
    const s = getActiveStriker();
    ai.timer += dt;

    if (ai.stage === 'think') {
      if (ai.timer >= ai.duration) {
        const plan = computeAiShot();
        ai.startX = s.x;
        ai.targetX = plan.targetX;
        ai.dirX = plan.dirX;
        ai.dirY = plan.dirY;
        ai.power = plan.power;
        ai.stage = 'slide';
        ai.timer = 0;
        ai.duration = Math.max(0.28, Math.min(0.7, Math.abs(ai.targetX - ai.startX) / 420));
      }
      return;
    }

    if (ai.stage === 'slide') {
      const t = Math.min(1, ai.timer / ai.duration);
      const eased = 1 - Math.pow(1 - t, 3);
      s.x = ai.startX + (ai.targetX - ai.startX) * eased;
      s.y = P2_BASELINE_Y;
      updateOverlapState();
      syncSliderFromStriker();

      if (t >= 1) {
        ai.stage = 'aim';
        ai.timer = 0;
        ai.duration = 0.52;
        const pullDist = MIN_PULL + ai.power * (MAX_PULL - MIN_PULL);
        state.aim.active = true;
        state.aim.valid = true;
        state.aim.dirX = ai.dirX;
        state.aim.dirY = ai.dirY;
        state.aim.power = ai.power;
        state.aim.pullX = -ai.dirX * pullDist;
        state.aim.pullY = -ai.dirY * pullDist;
      }
      return;
    }

    if (ai.stage === 'aim') {
      if (ai.timer >= ai.duration) {
        const shotValid = !state.activeStrikerOverlap;
        if (!shotValid) {
          const safeX = findClearBaselinePos(ai.targetX, getSeatConfig(2));
          s.x = safeX;
          updateOverlapState();
          syncSliderFromStriker();
        }
        state.aiTurn = null;
        fireStriker();
      }
    }
  }

  function syncPlayersFromBoard() {
    state.players[1].pocketed = state.coins
      .filter((c) => c.pocketed && c.type === 'white')
      .map((c) => c.type);
    state.players[2].pocketed = state.coins
      .filter((c) => c.pocketed && c.type === 'black')
      .map((c) => c.type);
  }

  function finishTwoPlayerGame(winnerId, loserCoinsRemaining) {
    state.gameOver = true;
    crazyGames.setGameplayActive(false);
    state.phase = 'aim';
    updateSideSlidersState();

    const winner = state.players[winnerId];
    const loserId = winnerId === 1 ? 2 : 1;
    const loser = state.players[loserId];

    // Remaining opponent coins bonus (+10 each)
    winner.bonusPoints = loserCoinsRemaining * COIN_POINTS;
    recalculateScores();
    updateHUD();
    sound.playWin();

    dom.winnerEyebrow.textContent = state.mode === '4p' ? '2V2 MATCH COMPLETE' : 'MATCH COMPLETE';
    dom.gameOverTitle.textContent = `${winner.name} Wins!`;
    const teammates =
      winnerId === 1
        ? `${state.seatNames[1]} & ${state.seatNames[3]}`
        : `${state.seatNames[2]} & ${state.seatNames[4]}`;
    dom.gameOverSubtitle.textContent =
      state.mode === '4p'
        ? `${teammates} cleared all ${winner.color} coins!${loserCoinsRemaining > 0 ? ` (+${winner.bonusPoints} bonus)` : ''}`
        : loserCoinsRemaining > 0
        ? `Cleared all ${winner.color} coins! +${winner.bonusPoints} bonus from ${loserCoinsRemaining} remaining opponent coin${loserCoinsRemaining === 1 ? '' : 's'}.`
        : `Cleared all ${winner.color} coins in a thrilling finish!`;

    dom.finalScoreboard.className = 'final-scoreboard';
    dom.finalScoreboard.innerHTML = [1, 2]
      .map((pid) => {
        const pl = state.players[pid];
        const isWin = pid === winnerId;
        const coinPts = pl.pocketed.length * COIN_POINTS;
        const queenPts = pl.hasQueen ? QUEEN_POINTS : 0;
        const subNames =
          state.mode === '4p'
            ? `<div style="font-size:0.75rem;color:var(--text-muted);margin:-6px 0 8px;">${escapeHtml(pid === 1 ? state.seatNames[1] : state.seatNames[2])} &amp; ${escapeHtml(pid === 1 ? state.seatNames[3] : state.seatNames[4])}</div>`
            : '';
        return `
          <div class="final-card ${isWin ? 'winner' : ''}">
            <div class="final-card-head">
              <strong>${escapeHtml(pl.name)} ${isWin ? '&#127942;' : ''}</strong>
              <span class="final-total">${pl.score}</span>
            </div>
            ${subNames}
            <div class="final-breakdown">
              <div><span>Coins (${pl.pocketed.length})</span><span>+${coinPts}</span></div>
              <div><span>Queen Bonus</span><span>+${queenPts}</span></div>
              <div><span>Opponent Bonus</span><span>+${pl.bonusPoints}</span></div>
              <div><span>Fouls (${pl.fouls})</span><span>-${pl.penaltyPoints}</span></div>
            </div>
          </div>
        `;
      })
      .join('');

    dom.gameOverModal.hidden = false;
  }

  function finishPracticeGame() {
    state.gameOver = true;
    crazyGames.setGameplayActive(false);
    state.phase = 'aim';
    updateSideSlidersState();
    recalculateScores();
    updateHUD();
    sound.playWin();

    const p = state.practice;
    const accuracy = p.shots > 0 ? Math.round((p.scoringShots / p.shots) * 100) : 0;

    dom.winnerEyebrow.textContent = 'PRACTICE COMPLETE';
    dom.gameOverTitle.textContent = 'Board Cleared!';
    dom.gameOverSubtitle.textContent = `You cleared all 19 coins in ${p.shots} shot${p.shots === 1 ? '' : 's'}!`;

    dom.finalScoreboard.className = 'final-scoreboard single';
    dom.finalScoreboard.innerHTML = `
      <div class="final-card winner">
        <div class="final-card-head">
          <strong>${escapeHtml(state.players[1].name)}</strong>
          <span class="final-total">${state.players[1].score}</span>
        </div>
        <div class="final-breakdown">
          <div><span>Coins Pocketed</span><span>19 / 19</span></div>
          <div><span>Total Shots</span><span>${p.shots}</span></div>
          <div><span>Accuracy</span><span>${accuracy}%</span></div>
          <div><span>Best Streak</span><span>${p.bestStreak}</span></div>
          <div><span>Fouls (${p.fouls})</span><span>-${p.penaltyPoints}</span></div>
        </div>
      </div>
    `;

    dom.gameOverModal.hidden = false;
  }

  // =========================================================
  // PHYSICS SIMULATION (SUB-STEPPED)
  // =========================================================
  function stepPhysics(dt) {
    if (state.phase !== 'moving' && state.phase !== 'settling') return;

    const subDt = dt / SUBSTEPS;
    const activeStriker = getActiveStriker();

    for (let step = 0; step < SUBSTEPS; step++) {
      // Collect active movable bodies
      const bodies = [];
      if (!activeStriker.pocketed) bodies.push(activeStriker);
      for (let i = 0; i < state.coins.length; i++) {
        if (!state.coins[i].pocketed) bodies.push(state.coins[i]);
      }

      // 1. Move + pocket funnel gravity
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        b.x += b.vx * subDt;
        b.y += b.vy * subDt;

        // Gentle pocket rim gravity pull
        for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
          const p = POCKETS[pIdx];
          const dx = p.x - b.x;
          const dy = p.y - b.y;
          const dist = Math.hypot(dx, dy);
          if (dist < POCKET_RADIUS * 1.18 && dist > 1) {
            const pull = ((POCKET_RADIUS * 1.18 - dist) / (POCKET_RADIUS * 1.18)) * 900;
            b.vx += (dx / dist) * pull * subDt;
            b.vy += (dy / dist) * pull * subDt;
          }
        }
      }

      // 2. Circle-circle collisions (elastic + mass weighted + positional correction)
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i];
          const b = bodies[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.r + b.r;
          const distSq = dx * dx + dy * dy;

          if (distSq < minDist * minDist && distSq > 0.0001) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minDist - dist;

            const totalInvMass = 1 / a.mass + 1 / b.mass;
            const corrA = (1 / a.mass) / totalInvMass;
            const corrB = (1 / b.mass) / totalInvMass;

            // Positional correction
            a.x -= nx * overlap * corrA;
            a.y -= ny * overlap * corrA;
            b.x += nx * overlap * corrB;
            b.y += ny * overlap * corrB;

            // Impulse
            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const velAlongNormal = rvx * nx + rvy * ny;

            if (velAlongNormal < 0) {
              const jImp = (-(1 + RESTITUTION_COIN) * velAlongNormal) / totalInvMass;
              const ix = jImp * nx;
              const iy = jImp * ny;

              a.vx -= ix / a.mass;
              a.vy -= iy / a.mass;
              b.vx += ix / b.mass;
              b.vy += iy / b.mass;

              const impact = Math.abs(velAlongNormal) / 680;
              if (impact > 0.08 && step === 0) {
                sound.playCoinHit(impact);
                if (impact > 0.55) {
                  spawnBurst((a.x + b.x) / 2, (a.y + b.y) / 2, '#f7e5be', 4);
                  state.screenShake = Math.max(state.screenShake, Math.min(3.5, impact * 2.2));
                }
              }
            }
          }
        }
      }

      // 3. Wall / cushion collisions (skipping hard corners near pockets so coins funnel in)
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        let nearPocket = false;
        for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
          const p = POCKETS[pIdx];
          if (Math.hypot(b.x - p.x, b.y - p.y) < POCKET_RADIUS + b.r * 0.55) {
            nearPocket = true;
            break;
          }
        }

        if (!nearPocket) {
          let hitSpeed = 0;
          if (b.x - b.r < PLAY_MIN) {
            b.x = PLAY_MIN + b.r;
            hitSpeed = Math.abs(b.vx);
            b.vx = Math.abs(b.vx) * RESTITUTION_WALL;
          } else if (b.x + b.r > PLAY_MAX) {
            b.x = PLAY_MAX - b.r;
            hitSpeed = Math.abs(b.vx);
            b.vx = -Math.abs(b.vx) * RESTITUTION_WALL;
          }

          if (b.y - b.r < PLAY_MIN) {
            b.y = PLAY_MIN + b.r;
            hitSpeed = Math.max(hitSpeed, Math.abs(b.vy));
            b.vy = Math.abs(b.vy) * RESTITUTION_WALL;
          } else if (b.y + b.r > PLAY_MAX) {
            b.y = PLAY_MAX - b.r;
            hitSpeed = Math.max(hitSpeed, Math.abs(b.vy));
            b.vy = -Math.abs(b.vy) * RESTITUTION_WALL;
          }

          if (hitSpeed > 45 && step === 0) {
            sound.playWallHit(hitSpeed / 580);
          }
        } else {
          // Absolute safety clamp inside pocket bowl
          b.x = Math.max(PLAY_MIN + 2, Math.min(PLAY_MAX - 2, b.x));
          b.y = Math.max(PLAY_MIN + 2, Math.min(PLAY_MAX - 2, b.y));
        }

        // 4. Pocket capture check
        for (let pIdx = 0; pIdx < POCKETS.length; pIdx++) {
          const p = POCKETS[pIdx];
          const dist = Math.hypot(b.x - p.x, b.y - p.y);
          const captureRadius = b.id.startsWith('s') ? POCKET_RADIUS * 0.78 : POCKET_RADIUS * 0.88;
          if (dist < captureRadius) {
            handlePocketed(b, p);
            break;
          }
        }
      }

      // 5. Realistic wooden surface friction
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.pocketed) continue;
        const speed = Math.hypot(b.vx, b.vy);
        if (speed > 0) {
          const damp = Math.exp(-VISCOUS_DRAG * subDt);
          b.vx *= damp;
          b.vy *= damp;
          const afterSpeed = Math.hypot(b.vx, b.vy);
          const drop = LINEAR_FRICTION * subDt;
          if (afterSpeed <= drop || afterSpeed < STOP_SPEED) {
            b.vx = 0;
            b.vy = 0;
          } else {
            const scale = (afterSpeed - drop) / afterSpeed;
            b.vx *= scale;
            b.vy *= scale;
          }
        }
      }
    }

    // Check if everything stopped
    let anyMoving = false;
    if (!activeStriker.pocketed && Math.hypot(activeStriker.vx, activeStriker.vy) > STOP_SPEED) {
      anyMoving = true;
    }
    if (!anyMoving) {
      for (let i = 0; i < state.coins.length; i++) {
        const c = state.coins[i];
        if (!c.pocketed && Math.hypot(c.vx, c.vy) > STOP_SPEED) {
          anyMoving = true;
          break;
        }
      }
    }

    if (!anyMoving && state.sinkingCoins.length === 0) {
      state.phase = 'settling';
      state.settleTimer += dt;
      if (state.settleTimer >= 0.24) {
        resolveTurn();
      }
    } else {
      state.phase = 'moving';
      state.settleTimer = 0;
    }
  }

  function handlePocketed(body, pocket) {
    if (body.pocketed) return;
    body.pocketed = true;
    body.vx = 0;
    body.vy = 0;

    const isStriker = body.id.startsWith('s');

    state.sinkingCoins.push({
      x: body.x,
      y: body.y,
      tx: pocket.x,
      ty: pocket.y,
      r: body.r,
      type: isStriker ? (body.owner === 1 ? 'striker1' : 'striker2') : body.type,
      progress: 0
    });

    if (isStriker) {
      if (state.turnRecord) state.turnRecord.strikerPocketed = true;
      sound.playFoul();
      spawnBurst(pocket.x, pocket.y, '#ff6875', 14);
      state.screenShake = Math.max(state.screenShake, 4.5);
    } else {
      if (state.turnRecord) state.turnRecord.pocketedTypes.push(body.type);
      const isQueen = body.type === 'queen';
      sound.playPocket(isQueen);
      const color = isQueen ? '#ff6978' : body.type === 'white' ? '#fff2d0' : '#d6a244';
      spawnBurst(pocket.x, pocket.y, color, isQueen ? 24 : 15);
      addFloatingText(
        pocket.x + (pocket.x < CENTER ? 38 : -38),
        pocket.y + (pocket.y < CENTER ? 36 : -36),
        isQueen ? 'QUEEN!' : `+${COIN_POINTS}`,
        isQueen ? '#ff9ea7' : '#f8dca0'
      );
      state.screenShake = Math.max(state.screenShake, isQueen ? 4 : 2.5);
    }
  }

  // =========================================================
  // VISUAL EFFECTS (PARTICLES, FLOATING TEXTS, SINKING)
  // =========================================================
  function spawnBurst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 50 + Math.random() * 190;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2 + Math.random() * 3.5,
        color,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35
      });
    }
  }

  function addFloatingText(x, y, text, color) {
    state.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0,
      maxLife: 1.05
    });
  }

  function updateEffects(dt) {
    state.pulsePhase += dt * 4.5;
    if (state.screenShake > 0) {
      state.screenShake = Math.max(0, state.screenShake - dt * 18);
    }

    for (let i = state.sinkingCoins.length - 1; i >= 0; i--) {
      const s = state.sinkingCoins[i];
      s.progress += dt * 4.2;
      s.x += (s.tx - s.x) * Math.min(1, dt * 14);
      s.y += (s.ty - s.y) * Math.min(1, dt * 14);
      if (s.progress >= 1) state.sinkingCoins.splice(i, 1);
    }

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      if (p.life >= p.maxLife) state.particles.splice(i, 1);
    }

    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const t = state.floatingTexts[i];
      t.life += dt;
      t.y -= 34 * dt;
      if (t.life >= t.maxLife) state.floatingTexts.splice(i, 1);
    }
  }

  // =========================================================
  // RENDERING
  // =========================================================
  function render() {
    ctx.save();
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

    const displaySize = dom.canvas.width / state.dpr;
    const scale = displaySize / BOARD_SIZE;
    ctx.scale(scale, scale);

    // Subtle impact shake
    if (state.screenShake > 0.05) {
      const sx = (Math.random() - 0.5) * state.screenShake * 2;
      const sy = (Math.random() - 0.5) * state.screenShake * 2;
      ctx.translate(sx, sy);
    }

    // 1. Pre-rendered wooden board
    if (state.boardCanvas) {
      ctx.drawImage(state.boardCanvas, 0, 0);
    }

    // 2. Highlight active player's baseline softly (+ seat badges in 4P mode)
    if (state.screen === 'game' && state.mode === '4p') {
      drawSeatLabelsOnFrame();
    }
    if (state.screen === 'game' && state.phase === 'aim' && !state.gameOver) {
      drawActiveBaselineGlow();
    }

    // 3. Inactive team's striker resting inside its brass frame caddy
    if (state.screen === 'game') {
      const activeTeam = getActiveTeamId();
      const inactiveOwner = state.mode === 'practice' ? 2 : activeTeam === 1 ? 2 : 1;
      const caddyX = inactiveOwner === 2 ? 31 : BOARD_SIZE - 31;
      drawStrikerGraphic(caddyX, CENTER, 17, inactiveOwner, false, 0.92);
    }

    // 4. Sinking coins inside pockets
    for (const sc of state.sinkingCoins) {
      const scaleFactor = Math.max(0.1, 1 - sc.progress * 0.78);
      const alpha = Math.max(0, 1 - sc.progress);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(sc.x, sc.y);
      ctx.scale(scaleFactor, scaleFactor);
      if (sc.type === 'striker1' || sc.type === 'striker2') {
        drawStrikerGraphic(0, 0, sc.r, sc.type === 'striker1' ? 1 : 2, false, 1);
      } else {
        drawCoinGraphic(0, 0, sc.r, sc.type);
      }
      ctx.restore();
    }

    // 5. Active coins on board
    for (const coin of state.coins) {
      if (!coin.pocketed) {
        drawCoinGraphic(coin.x, coin.y, coin.r, coin.type);
      }
    }

    // 6. Active striker + Aim guide
    const striker = getActiveStriker();
    if (state.screen === 'game' && !striker.pocketed) {
      if (state.phase === 'aim' && state.aim.active && state.aim.valid && !state.activeStrikerOverlap) {
        drawAimGuide(striker);
      }
      drawStrikerGraphic(
        striker.x,
        striker.y,
        striker.r,
        striker.owner,
        state.phase === 'aim' && !state.gameOver,
        1,
        state.phase === 'aim' && state.activeStrikerOverlap
      );
    }

    // 7. Particles
    for (const p of state.particles) {
      const alpha = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 8. Floating texts
    for (const t of state.floatingTexts) {
      const alpha = 1 - Math.pow(t.life / t.maxLife, 1.5);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 20px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(20, 10, 4, 0.85)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawSeatLabelsOnFrame() {
    const seats = [
      { id: 1, x: CENTER, y: BOARD_SIZE - 30, rot: 0, text: `P1: ${state.seatNames[1]}` },
      { id: 2, x: BOARD_SIZE - 30, y: CENTER - 110, rot: -Math.PI / 2, text: `P2: ${state.seatNames[2]}` },
      { id: 3, x: CENTER, y: 30, rot: 0, text: `P3: ${state.seatNames[3]}` },
      { id: 4, x: 30, y: CENTER + 110, rot: Math.PI / 2, text: `P4: ${state.seatNames[4]}` }
    ];
    seats.forEach((st) => {
      const isActive = state.currentPlayer === st.id && !state.gameOver;
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.rotate(st.rot);
      ctx.font = '800 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = Math.max(96, ctx.measureText(st.text).width + 26);
      roundRectPath(ctx, -w / 2, -13, w, 26, 13);
      ctx.fillStyle = isActive ? 'rgba(220, 168, 70, 0.95)' : 'rgba(24, 13, 7, 0.72)';
      ctx.fill();
      ctx.strokeStyle = isActive ? '#fff3cb' : 'rgba(220, 168, 70, 0.36)';
      ctx.lineWidth = isActive ? 2 : 1.2;
      ctx.stroke();
      ctx.fillStyle = isActive ? '#1c1006' : 'rgba(244, 210, 132, 0.8)';
      ctx.fillText(st.text, 0, 0.5);
      ctx.restore();
    });
  }

  function drawActiveBaselineGlow() {
    const cfg = getSeatConfig();
    const pulse = 0.24 + Math.sin(state.pulsePhase) * 0.1;
    ctx.save();
    if (cfg.axis === 'x') {
      roundRectPath(
        ctx,
        BASELINE_MIN_X - 18,
        cfg.fixed - 20,
        BASELINE_MAX_X - BASELINE_MIN_X + 36,
        40,
        20
      );
    } else {
      roundRectPath(
        ctx,
        cfg.fixed - 20,
        BASELINE_MIN_X - 18,
        40,
        BASELINE_MAX_X - BASELINE_MIN_X + 36,
        20
      );
    }
    ctx.strokeStyle = state.activeStrikerOverlap
      ? 'rgba(235, 70, 82, 0.72)'
      : `rgba(244, 210, 132, ${pulse + 0.22})`;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  function drawCoinGraphic(x, y, r, type) {
    ctx.save();
    ctx.translate(x, y);

    // Contact shadow
    ctx.fillStyle = 'rgba(26, 12, 4, 0.34)';
    ctx.beginPath();
    ctx.arc(2.5, 3.8, r * 0.98, 0, Math.PI * 2);
    ctx.fill();

    // Base disc gradient
    const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.12, 0, 0, r);
    if (type === 'white') {
      grad.addColorStop(0, '#fffdf7');
      grad.addColorStop(0.65, '#ead8b5');
      grad.addColorStop(1, '#baa070');
    } else if (type === 'black') {
      grad.addColorStop(0, '#625247');
      grad.addColorStop(0.45, '#2b221d');
      grad.addColorStop(1, '#0d0907');
    } else {
      // Queen
      grad.addColorStop(0, '#ff7d89');
      grad.addColorStop(0.48, '#c91f2f');
      grad.addColorStop(1, '#6f0b14');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Outer edge bevel
    ctx.strokeStyle =
      type === 'white'
        ? '#9d7f4d'
        : type === 'black'
        ? '#776251'
        : '#f4d284';
    ctx.lineWidth = type === 'queen' ? 1.8 : 1.4;
    ctx.stroke();

    // Carved concentric grooves
    ctx.strokeStyle =
      type === 'white'
        ? 'rgba(130, 96, 52, 0.36)'
        : type === 'black'
        ? 'rgba(220, 190, 150, 0.22)'
        : 'rgba(248, 214, 130, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2);
    ctx.stroke();

    // Queen royal crown emblem
    if (type === 'queen') {
      ctx.fillStyle = '#fae0a0';
      ctx.beginPath();
      ctx.moveTo(-6, 4);
      ctx.lineTo(-7, -3);
      ctx.lineTo(-2.5, 0.5);
      ctx.lineTo(0, -5);
      ctx.lineTo(2.5, 0.5);
      ctx.lineTo(7, -3);
      ctx.lineTo(6, 4);
      ctx.closePath();
      ctx.fill();
    }

    // Specular gloss highlight
    ctx.fillStyle = type === 'black' ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.34)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.28, -r * 0.3, r * 0.32, r * 0.16, -0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawStrikerGraphic(x, y, r, owner, highlightActive, alpha = 1, isOverlap = false) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);

    // Active pulse ring
    if (highlightActive && !state.aim.active) {
      const pulseR = r + 5 + Math.sin(state.pulsePhase) * 2.5;
      ctx.strokeStyle = isOverlap ? 'rgba(255, 76, 90, 0.9)' : 'rgba(248, 220, 148, 0.78)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Drop shadow
    ctx.fillStyle = 'rgba(24, 10, 4, 0.42)';
    ctx.beginPath();
    ctx.arc(3, 4.5, r * 1.0, 0, Math.PI * 2);
    ctx.fill();

    // Striker body
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.32, r * 0.12, 0, 0, r);
    if (isOverlap) {
      grad.addColorStop(0, '#ff99a2');
      grad.addColorStop(0.6, '#d93844');
      grad.addColorStop(1, '#751019');
    } else if (owner === 1) {
      // Ivory & Gold striker (Player 1)
      grad.addColorStop(0, '#fffef9');
      grad.addColorStop(0.58, '#efdcb5');
      grad.addColorStop(1, '#a98142');
    } else {
      // Obsidian-Teal & Brass striker (Player 2)
      grad.addColorStop(0, '#628594');
      grad.addColorStop(0.52, '#213742');
      grad.addColorStop(1, '#0c161b');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Outer metallic ring
    ctx.strokeStyle = isOverlap ? '#ffd0d4' : '#f4d284';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Ornate compass inlay
    ctx.strokeStyle = owner === 1 ? 'rgba(130, 82, 24, 0.55)' : 'rgba(244, 210, 132, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillStyle = owner === 1 ? '#b22230' : '#e0aa4b';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(r * 0.14, 0);
      ctx.lineTo(0, r * 0.14);
      ctx.lineTo(-r * 0.14, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.fillStyle = owner === 1 ? '#f4d284' : '#fff2d0';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
    ctx.fill();

    // Gloss highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.28, -r * 0.32, r * 0.34, r * 0.14, -0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawAimGuide(striker) {
    const { dirX, dirY, power, pullX, pullY } = state.aim;

    // Color shifts gold -> amber -> crimson with power
    const hue = 48 - power * 38;
    const powerColor = `hsl(${hue}, 92%, 60%)`;

    // 1. Slingshot pull arrow behind striker
    const backX = striker.x + pullX;
    const backY = striker.y + pullY;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 238, 194, 0.72)';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(striker.x, striker.y);
    ctx.lineTo(backX, backY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Pull handle dot
    ctx.fillStyle = powerColor;
    ctx.strokeStyle = '#fff5dc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(backX, backY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 2. Radial power gauge around striker
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(striker.x, striker.y, striker.r + 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = powerColor;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(striker.x, striker.y, striker.r + 10, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
    ctx.stroke();

    // 3. Forward trajectory raycast (find first coin or wall hit)
    const maxRay = 260 + power * 380;
    const hit = castAimRay(striker.x, striker.y, striker.r, dirX, dirY, maxRay);

    ctx.strokeStyle = powerColor;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 9]);
    ctx.beginPath();
    ctx.moveTo(striker.x + dirX * (striker.r + 4), striker.y + dirY * (striker.r + 4));
    ctx.lineTo(hit.x, hit.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ghost striker circle at impact point
    ctx.strokeStyle = 'rgba(255, 245, 214, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hit.x, hit.y, striker.r, 0, Math.PI * 2);
    ctx.stroke();

    // If hitting a coin, show short predicted coin direction!
    if (hit.coin) {
      const cnx = hit.coin.x - hit.x;
      const cny = hit.coin.y - hit.y;
      const len = Math.hypot(cnx, cny) || 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(hit.coin.x, hit.coin.y);
      ctx.lineTo(hit.coin.x + (cnx / len) * 62, hit.coin.y + (cny / len) * 62);
      ctx.stroke();
    }

    // Power % badge near pull handle
    const pct = Math.round(power * 100);
    const lx = Math.max(PLAY_MIN + 26, Math.min(PLAY_MAX - 26, backX));
    const ly = Math.max(PLAY_MIN + 18, Math.min(PLAY_MAX - 18, backY + (pullY >= 0 ? 22 : -22)));
    ctx.font = '800 13px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(22, 12, 6, 0.88)';
    roundRectPath(ctx, lx - 24, ly - 11, 48, 22, 11);
    ctx.fill();
    ctx.fillStyle = powerColor;
    ctx.fillText(`${pct}%`, lx, ly + 0.5);

    ctx.restore();
  }

  function castAimRay(sx, sy, sr, dx, dy, maxDist) {
    let bestT = maxDist;
    let hitCoin = null;

    // Intersect with coins (expanded by striker radius)
    const coins = getActiveCoins();
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i];
      const fx = sx - c.x;
      const fy = sy - c.y;
      const R = sr + c.r;
      const b = 2 * (fx * dx + fy * dy);
      const q = fx * fx + fy * fy - R * R;
      const disc = b * b - 4 * q;
      if (disc >= 0) {
        const t = (-b - Math.sqrt(disc)) / 2;
        if (t > 2 && t < bestT) {
          bestT = t;
          hitCoin = c;
        }
      }
    }

    // Intersect with cushion bounds
    const minX = PLAY_MIN + sr;
    const maxX = PLAY_MAX - sr;
    const minY = PLAY_MIN + sr;
    const maxY = PLAY_MAX - sr;

    if (dx < -0.0001) {
      const t = (minX - sx) / dx;
      if (t > 0 && t < bestT) { bestT = t; hitCoin = null; }
    } else if (dx > 0.0001) {
      const t = (maxX - sx) / dx;
      if (t > 0 && t < bestT) { bestT = t; hitCoin = null; }
    }

    if (dy < -0.0001) {
      const t = (minY - sy) / dy;
      if (t > 0 && t < bestT) { bestT = t; hitCoin = null; }
    } else if (dy > 0.0001) {
      const t = (maxY - sy) / dy;
      if (t > 0 && t < bestT) { bestT = t; hitCoin = null; }
    }

    return {
      x: sx + dx * bestT,
      y: sy + dy * bestT,
      coin: hitCoin
    };
  }

  // =========================================================
  // HUD & UI UPDATES
  // =========================================================
  function updateHUD() {
    const p1 = state.players[1];
    const p2 = state.players[2];

    dom.p1NameDisplay.textContent = p1.name;
    dom.p2NameDisplay.textContent = p2.name;

    if (state.mode === 'practice') {
      const p = state.practice;
      const left = getActiveCoins().length;
      const acc = p.shots > 0 ? Math.round((p.scoringShots / p.shots) * 100) : 0;

      dom.p1Score.textContent = String(p1.score);
      dom.p1Left.textContent = String(left);
      dom.p1Fouls.textContent = String(p.fouls);
      dom.p1QueenTag.hidden = !p.hasQueen;
      dom.p1Card.classList.add('active');

      renderTray(dom.p1Tray, p.pocketed, p.hasQueen);

      dom.practiceShots.textContent = String(p.shots);
      dom.practiceAccuracy.textContent = `${acc}%`;
      dom.practiceStreak.textContent = String(p.bestStreak);
      dom.practiceRemaining.textContent = String(left);
      dom.practiceCurrentStreak.textContent = String(p.streak);
      dom.practiceQueenStatus.textContent = p.hasQueen ? 'Pocketed (+30)' : 'On Board';

      dom.turnDot.className = 'turn-dot queen';
      dom.turnText.textContent =
        state.phase === 'aim' ? `${p1.name} — Practice Shot` : 'Coins Moving...';
      dom.queenAlertBar.hidden = true;
    } else {
      const p1Left = countCoinsOnBoard('white');
      const p2Left = countCoinsOnBoard('black');

      dom.p1Score.textContent = String(p1.score);
      dom.p1Left.textContent = String(p1Left);
      dom.p1Fouls.textContent = String(p1.fouls);
      dom.p1QueenTag.hidden = !p1.hasQueen;

      dom.p2Score.textContent = String(p2.score);
      dom.p2Left.textContent = String(p2Left);
      dom.p2Fouls.textContent = String(p2.fouls);
      dom.p2QueenTag.hidden = !p2.hasQueen;

      renderTray(dom.p1Tray, p1.pocketed, p1.hasQueen);
      renderTray(dom.p2Tray, p2.pocketed, p2.hasQueen);

      const activeTeamId = getActiveTeamId();
      const isTeam1Turn = activeTeamId === 1;
      dom.p1Card.classList.toggle('active', isTeam1Turn && !state.gameOver);
      dom.p2Card.classList.toggle('active', !isTeam1Turn && !state.gameOver);

      if (state.mode === '4p') {
        [1, 2, 3, 4].forEach((seatId) => {
          dom[`chipSeat${seatId}`].classList.toggle('active', state.currentPlayer === seatId && !state.gameOver);
        });
      }

      const activeTeam = state.players[activeTeamId];
      const activeName = getActivePlayerName();
      const activeSeat = getSeatConfig();
      dom.turnDot.className = `turn-dot ${activeTeam.color}`;
      if (state.gameOver) {
        dom.turnText.textContent = 'Match Complete';
      } else if (state.phase === 'aim') {
        const seatSuffix = state.mode === '4p' ? ` (${activeSeat.label})` : '';
        dom.turnText.textContent =
          state.queenState === 'pending_cover' && state.queenPendingPlayer === activeTeamId
            ? `${activeName}${seatSuffix} — Cover Queen!`
            : `${activeName}${seatSuffix}'s Turn`;
      } else {
        dom.turnText.textContent = `${activeName}'s Shot...`;
      }

      if (state.queenState === 'pending_cover' && state.queenPendingPlayer) {
        const qp = state.players[state.queenPendingPlayer];
        dom.queenAlertBar.hidden = false;
        dom.queenAlertText.textContent = `${activeName} (${qp.name}) must pocket one ${qp.color} coin on this shot to cover the Queen (+${QUEEN_POINTS} bonus).`;
      } else {
        dom.queenAlertBar.hidden = true;
      }
    }

    updateSideSlidersState();
  }

  function renderTray(container, coinTypes, hasQueen) {
    const items = [];
    if (hasQueen) items.push('queen');
    coinTypes.forEach((t) => items.push(t));

    if (items.length === 0) {
      container.innerHTML = '<span class="tray-empty">None yet</span>';
      return;
    }

    container.innerHTML = items.map((t) => `<span class="tray-coin ${t}"></span>`).join('');
  }

  function showToast(msg, kind = '') {
    dom.toastBanner.textContent = msg;
    dom.toastBanner.className = `toast-banner show ${kind}`.trim();
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      dom.toastBanner.classList.remove('show');
    }, 2200);
  }

  function updateSoundButtons() {
    const on = sound.enabled;
    dom.soundBtn.setAttribute('aria-pressed', String(on));
    dom.homeSoundBtn.setAttribute('aria-pressed', String(on));
    dom.soundBtnIcon.innerHTML = on ? '&#128266;' : '&#128263;';
    const homeIcon = dom.homeSoundBtn.querySelector('.sound-icon');
    const homeLabel = dom.homeSoundBtn.querySelector('.sound-label');
    if (homeIcon) homeIcon.innerHTML = on ? '&#128266;' : '&#128263;';
    if (homeLabel) homeLabel.textContent = on ? 'Sound: ON' : 'Sound: OFF';
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================
  // INPUT HANDLING (POINTER MOUSE/TOUCH + SLIDER + KEYBOARD)
  // =========================================================
  function getCanvasCoords(ev) {
    const rect = dom.canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * BOARD_SIZE;
    const y = ((ev.clientY - rect.top) / rect.height) * BOARD_SIZE;
    return { x, y };
  }

  dom.canvas.addEventListener('pointerdown', (ev) => {
    sound.unlock();
    if (state.screen !== 'game' || state.phase !== 'aim' || state.paused || state.gameOver || isAiTurn()) return;

    const pt = getCanvasCoords(ev);
    const striker = getActiveStriker();
    const dist = Math.hypot(pt.x - striker.x, pt.y - striker.y);

    // Clicking/touching on or near the striker starts slingshot aiming
    if (dist <= striker.r + 22) {
      state.aim.active = true;
      state.aim.pointerId = ev.pointerId;
      state.aim.valid = false;
      updateAimFromPointer(pt);
      dom.canvas.setPointerCapture(ev.pointerId);
      dom.canvas.style.cursor = 'grabbing';
      return;
    }

    // Clicking/tapping empty space along the active horizontal or vertical baseline repositions the striker
    const cfg = getSeatConfig();
    if (
      cfg.axis === 'x' &&
      Math.abs(pt.y - cfg.fixed) <= 28 &&
      pt.x >= BASELINE_MIN_X - 24 &&
      pt.x <= BASELINE_MAX_X + 24
    ) {
      setStrikerFromAxisPos(pt.x);
    } else if (
      cfg.axis === 'y' &&
      Math.abs(pt.x - cfg.fixed) <= 28 &&
      pt.y >= BASELINE_MIN_X - 24 &&
      pt.y <= BASELINE_MAX_X + 24
    ) {
      setStrikerFromAxisPos(pt.y);
    }
  });

  dom.canvas.addEventListener('pointermove', (ev) => {
    if (state.screen !== 'game' || state.phase !== 'aim' || state.paused || state.gameOver) return;
    const pt = getCanvasCoords(ev);

    if (state.aim.active && ev.pointerId === state.aim.pointerId) {
      updateAimFromPointer(pt);
      return;
    }

    // Friendly hover cursor feedback
    const striker = getActiveStriker();
    const dist = Math.hypot(pt.x - striker.x, pt.y - striker.y);
    dom.canvas.style.cursor = dist <= striker.r + 20 ? 'grab' : 'default';
  });

  function endPointerAim(ev) {
    if (!state.aim.active || ev.pointerId !== state.aim.pointerId) return;
    try {
      dom.canvas.releasePointerCapture(ev.pointerId);
    } catch (_) {
      // ignore
    }
    dom.canvas.style.cursor = 'default';

    if (state.aim.valid) {
      fireStriker();
    } else {
      state.aim.active = false;
      state.aim.valid = false;
    }
  }

  dom.canvas.addEventListener('pointerup', endPointerAim);
  dom.canvas.addEventListener('pointercancel', (ev) => {
    if (state.aim.active && ev.pointerId === state.aim.pointerId) {
      state.aim.active = false;
      state.aim.valid = false;
      dom.canvas.style.cursor = 'default';
    }
  });

  function updateAimFromPointer(pt) {
    const striker = getActiveStriker();
    let dx = pt.x - striker.x;
    let dy = pt.y - striker.y;
    const rawDist = Math.hypot(dx, dy);

    if (rawDist < MIN_PULL) {
      state.aim.valid = false;
      state.aim.power = 0;
      state.aim.pullX = 0;
      state.aim.pullY = 0;
      return;
    }

    const clampedDist = Math.min(MAX_PULL, rawDist);
    const nx = dx / rawDist;
    const ny = dy / rawDist;

    state.aim.pullX = nx * clampedDist;
    state.aim.pullY = ny * clampedDist;
    state.aim.dirX = -nx;
    state.aim.dirY = -ny;
    state.aim.power = (clampedDist - MIN_PULL) / (MAX_PULL - MIN_PULL);
    state.aim.valid = state.aim.power > 0.04;
  }

  // Wire all 4 per-player side striker sliders (mouse & touch)
  Object.keys(sideSliders).forEach((side) => {
    const obj = sideSliders[side];
    const el = obj.el;
    let draggingPointerId = null;

    const updateFromSliderEvent = (ev) => {
      if (state.phase !== 'aim' || state.paused || state.gameOver) return;
      if (getSeatConfig().side !== side) return;
      const rect = el.getBoundingClientRect();
      const pad = 14;
      let ratio = 0.5;
      if (obj.axis === 'x') {
        const usable = Math.max(1, rect.width - pad * 2);
        ratio = (ev.clientX - (rect.left + pad)) / usable;
      } else {
        const usable = Math.max(1, rect.height - pad * 2);
        ratio = (ev.clientY - (rect.top + pad)) / usable;
      }
      ratio = Math.max(0, Math.min(1, ratio));
      const targetPos = BASELINE_MIN_X + ratio * (BASELINE_MAX_X - BASELINE_MIN_X);
      setStrikerFromAxisPos(targetPos);
    };

    el.addEventListener('pointerdown', (ev) => {
      sound.unlock();
      if (state.phase !== 'aim' || state.paused || state.gameOver || isAiTurn()) return;
      if (getSeatConfig().side !== side) return;
      draggingPointerId = ev.pointerId;
      el.classList.add('dragging');
      try {
        el.setPointerCapture(ev.pointerId);
      } catch (_) {
        // ignore
      }
      updateFromSliderEvent(ev);
    });

    el.addEventListener('pointermove', (ev) => {
      if (draggingPointerId !== ev.pointerId) return;
      updateFromSliderEvent(ev);
    });

    const stopSliderDrag = (ev) => {
      if (draggingPointerId !== ev.pointerId) return;
      draggingPointerId = null;
      el.classList.remove('dragging');
      try {
        el.releasePointerCapture(ev.pointerId);
      } catch (_) {
        // ignore
      }
    };

    el.addEventListener('pointerup', stopSliderDrag);
    el.addEventListener('pointercancel', stopSliderDrag);
  });

  window.addEventListener('keydown', (ev) => {
    if (state.screen !== 'game') return;

    if (ev.key === 'Escape') {
      if (state.aim.active) {
        state.aim.active = false;
        state.aim.valid = false;
      } else if (!dom.rulesModal.hidden) {
        dom.rulesModal.hidden = true;
      } else {
        togglePause();
      }
      return;
    }

    if (ev.key === 'p' || ev.key === 'P') {
      togglePause();
      return;
    }

    if (state.phase === 'aim' && !state.paused && !state.gameOver && !isAiTurn()) {
      const step = ev.shiftKey ? 24 : 10;
      const cfg = getSeatConfig();
      const currentPos = cfg.axis === 'x' ? getActiveStriker().x : getActiveStriker().y;
      if (
        ev.key === 'ArrowLeft' ||
        ev.key === 'a' ||
        ev.key === 'A' ||
        ev.key === 'ArrowUp' ||
        ev.key === 'w' ||
        ev.key === 'W'
      ) {
        ev.preventDefault();
        setStrikerFromAxisPos(currentPos - step);
      } else if (
        ev.key === 'ArrowRight' ||
        ev.key === 'd' ||
        ev.key === 'D' ||
        ev.key === 'ArrowDown' ||
        ev.key === 's' ||
        ev.key === 'S'
      ) {
        ev.preventDefault();
        setStrikerFromAxisPos(currentPos + step);
      }
    }
  });

  // Home screen player setup tabs
  function setHomePlayerCount(count) {
    sound.unlock();
    sound.playUiClick();
    const isFour = count === 4;
    dom.tabTwoPlayer.classList.toggle('active', !isFour);
    dom.tabTwoPlayer.setAttribute('aria-selected', String(!isFour));
    dom.tabFourPlayer.classList.toggle('active', isFour);
    dom.tabFourPlayer.setAttribute('aria-selected', String(isFour));
    dom.p3InputGroup.hidden = !isFour;
    dom.p4InputGroup.hidden = !isFour;
    dom.p1InputLabel.textContent = isFour ? 'Player 1 (Bottom • White)' : 'Player 1 (White)';
    dom.p2InputLabel.textContent = isFour ? 'Player 2 (Right • Black)' : 'Player 2 (Black)';
  }

  dom.tabTwoPlayer.addEventListener('click', () => setHomePlayerCount(2));
  dom.tabFourPlayer.addEventListener('click', () => setHomePlayerCount(4));

  // AI difficulty pills
  const diffButtons = [dom.aiEasyBtn, dom.aiMediumBtn, dom.aiHardBtn];
  function setAiDifficulty(diff) {
    sound.unlock();
    sound.playUiClick();
    state.aiDifficulty = diff;
    diffButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.diff === diff);
    });
  }
  dom.aiEasyBtn.addEventListener('click', () => setAiDifficulty('easy'));
  dom.aiMediumBtn.addEventListener('click', () => setAiDifficulty('medium'));
  dom.aiHardBtn.addEventListener('click', () => setAiDifficulty('hard'));

  // UI Buttons
  dom.startTwoPlayerBtn.addEventListener('click', () => startGame('2p'));
  dom.startFourPlayerBtn.addEventListener('click', () => startGame('4p'));
  dom.startAiBtn.addEventListener('click', () => startGame('ai'));
  dom.startPracticeBtn.addEventListener('click', () => startGame('practice'));
  dom.homeBtn.addEventListener('click', goHome);
  dom.pauseHomeBtn.addEventListener('click', goHome);
  dom.gameOverHomeBtn.addEventListener('click', goHome);

  dom.pauseBtn.addEventListener('click', togglePause);
  dom.resumeBtn.addEventListener('click', togglePause);

  dom.restartBtn.addEventListener('click', () => startGame(state.mode));
  dom.pauseRestartBtn.addEventListener('click', () => startGame(state.mode));
  dom.playAgainBtn.addEventListener('click', () => startGame(state.mode));
  dom.practiceResetBtn.addEventListener('click', () => startGame('practice'));

  dom.soundBtn.addEventListener('click', () => {
    sound.toggle();
    updateSoundButtons();
  });
  dom.homeSoundBtn.addEventListener('click', () => {
    sound.toggle();
    updateSoundButtons();
  });

  dom.rulesToggleBtn.addEventListener('click', () => {
    sound.unlock();
    sound.playUiClick();
    dom.rulesModal.hidden = false;
  });
  dom.closeRulesBtn.addEventListener('click', () => {
    sound.playUiClick();
    dom.rulesModal.hidden = true;
  });
  dom.gotItRulesBtn.addEventListener('click', () => {
    sound.playUiClick();
    dom.rulesModal.hidden = true;
  });
  dom.rulesModal.addEventListener('click', (ev) => {
    if (ev.target === dom.rulesModal) dom.rulesModal.hidden = true;
  });

  // =========================================================
  // RESIZE & MAIN LOOP
  // =========================================================
  function resizeCanvas() {
    const rect = dom.canvasWrapper.getBoundingClientRect();
    const size = Math.max(240, Math.floor(Math.min(rect.width, rect.height)));
    if (size === 0) return;
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    dom.canvas.width = Math.floor(size * state.dpr);
    dom.canvas.height = Math.floor(size * state.dpr);
  }

  function gameLoop(timestamp) {
    if (!state.lastFrameTime) state.lastFrameTime = timestamp;
    const rawDt = (timestamp - state.lastFrameTime) / 1000;
    state.lastFrameTime = timestamp;
    const dt = Math.min(0.05, Math.max(0, rawDt));

    if (state.screen === 'game' && !state.paused) {
      updateAiTurn(dt);
      state.accumulator += dt;
      while (state.accumulator >= FIXED_DT) {
        stepPhysics(FIXED_DT);
        state.accumulator -= FIXED_DT;
      }
      updateEffects(dt);
      render();
    } else if (state.screen === 'game') {
      render();
    }

    state.rafId = requestAnimationFrame(gameLoop);
  }

  // Initialize once on load
  function init() {
    state.boardCanvas = createBoardCanvas();
    state.coins = createInitialCoins();
    updateSoundButtons();
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    state.rafId = requestAnimationFrame(gameLoop);
  }

  init();
})();
