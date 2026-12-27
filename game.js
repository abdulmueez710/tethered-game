/* ==========================================================================
   Tethered (Rope Bound) — Lightweight 2-Player Co-op Game Engine
   Vanilla JS + HTML5 Canvas + Web Audio API + Socket.io (optional local mode)
   ========================================================================== */
(() => {
  'use strict';

  // ==================== CONSTANTS & METADATA ====================
  const VW = 960;
  const VH = 540;
  const FIXED_DT = 1 / 60;
  const MAX_LEVEL = 6;
  const ROPE_NODES = 11;
  const ROPE_BASE_LEN = 165;
  const ROPE_MAX_LEN = 215;
  const ROPE_MIN_LEN = 50;
  const REVIVE_TIME = 5.0;
  const CHAT_DURATION = 2.5;
  const STORAGE_KEY = 'tethered_progress_v1';
  const SESSION_KEY = 'tethered_session_id';

  const LEVEL_META = [
    { id: 1, name: 'Mountain Ascent', short: 'Mountain', tag: 'Easy · Rope & Levers', mode: 'platform' },
    { id: 2, name: 'River Crossing', short: 'River', tag: 'Easy–Med · Boat Co-op', mode: 'river' },
    { id: 3, name: 'Skyscraper Climb', short: 'Skyscraper', tag: 'Medium · Vertical Climb', mode: 'platform' },
    { id: 4, name: 'Sunken Minecart', short: 'Minecart', tag: 'Med–Hard · Dark Rails', mode: 'minecart' },
    { id: 5, name: 'Stormy Ruins', short: 'Ruins', tag: 'Hard · Wind & Seesaws', mode: 'platform' },
    { id: 6, name: 'Rooftop Boss', short: 'Final Boss', tag: 'Very Hard · Mech Drone', mode: 'boss' }
  ];

  const QUICK_CHATS = {
    jump: { label: 'Jump!', icon: '⬆', color: '#dbeafe' },
    wait: { label: 'Wait!', icon: '✋', color: '#fef9c3' },
    pull: { label: 'Pull!', icon: '🪢', color: '#fed7aa' },
    go:   { label: 'Go!',   icon: '▶',  color: '#d1fae5' },
    help: { label: 'Help!', icon: '❗', color: '#fee2e2' },
    look: { label: 'Look!', icon: '👁', color: '#e9d5ff' }
  };

  // Input bitmask flags (compact for slow mobile connections)
  const IN_LEFT = 1;
  const IN_RIGHT = 2;
  const IN_UP = 4;
  const IN_DOWN = 8;
  const IN_JUMP = 16;
  const IN_ACTION = 32;
  const IN_FIRE = 64;

  // ==================== DOM REFERENCES ====================
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const $ = (id) => document.getElementById(id);
  const elHud = $('hud');
  const elHudLevel = $('hudLevel');
  const elHudHeart = $('hudHeart');
  const elHeartText = $('heartText');
  const elHudRole = $('hudRole');
  const elHudRoleHint = $('hudRoleHint');
  const elBtnSwap = $('btnSwapRoles');
  const elBtnMute = $('btnMute');
  const elBtnRestart = $('btnRestart');
  const elBtnMenu = $('btnMenu');

  const elNetBadge = $('netBadge');
  const elNetText = $('netText');

  const elQCWrap = $('quickChatWrap');
  const elQCMenu = $('quickChatMenu');
  const elBtnQC = $('btnQuickChat');

  const elTouchControls = $('touchControls');
  const elJoyZone = $('joyZone');
  const elJoyKnob = $('joyKnob');
  const elBtnTouchJump = $('btnTouchJump');
  const elBtnTouchAction = $('btnTouchAction');

  const elScreenHome = $('screenHome');
  const elScreenLobby = $('screenLobby');
  const elScreenLevelSelect = $('screenLevelSelect');
  const elScreenVictory = $('screenVictory');
  const elScreenDisconnect = $('screenDisconnect');

  const elBtnCreate = $('btnCreateRoom');
  const elBtnJoin = $('btnJoinRoom');
  const elBtnLocal = $('btnLocalMode');
  const elInputCode = $('inputRoomCode');
  const elHomeError = $('homeError');
  const elHomeHint = $('homeControlsHint');

  const elLobbyCode = $('lobbyCode');
  const elShareLink = $('shareLinkInput');
  const elBtnCopy = $('btnCopyLink');
  const elBtnLeaveLobby = $('btnLeaveLobby');

  const elLsRoomCode = $('lsRoomCode');
  const elLsSub = $('levelSelectSub');
  const elLevelGrid = $('levelGrid');
  const elLsWaitNote = $('lsWaitNote');
  const elBtnLeaveRoom = $('btnLeaveRoom');

  const elVictoryTitle = $('victoryTitle');
  const elVictorySub = $('victorySub');
  const elBtnNextLevel = $('btnNextLevel');
  const elBtnVictoryLevels = $('btnVictoryLevels');

  const elDisconnectTitle = $('disconnectTitle');
  const elDisconnectSub = $('disconnectSub');
  const elBtnDisconnectLeave = $('btnDisconnectLeave');

  const elToast = $('toast');

  // ==================== UTILITIES ====================
  const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
  const r1 = (n) => Math.round(n * 10) / 10;
  const r0 = (n) => Math.round(n);

  function rectOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  let toastTimer = null;
  function showToast(msg, ms = 2200) {
    elToast.textContent = msg;
    elToast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elToast.classList.add('hidden'), ms);
  }

  // ==================== PROGRESS & SESSION STORAGE ====================
  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          unlockedLevel: clamp(Number(parsed.unlockedLevel) || 1, 1, MAX_LEVEL),
          completedLevels: Array.isArray(parsed.completedLevels) ? parsed.completedLevels : []
        };
      }
    } catch (_) {}
    return { unlockedLevel: 1, completedLevels: [] };
  }

  function saveProgress(prog) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
    } catch (_) {}
  }

  function markLevelCompleted(levelId) {
    const p = loadProgress();
    if (!p.completedLevels.includes(levelId)) {
      p.completedLevels.push(levelId);
    }
    const next = clamp(levelId + 1, 1, MAX_LEVEL);
    if (next > p.unlockedLevel) p.unlockedLevel = next;
    saveProgress(p);
    progress = p;
    if (net.mode === 'online' && net.role === 1 && net.socket && net.socket.connected) {
      net.socket.emit('syncUnlocked', { unlockedLevel: p.unlockedLevel });
    }
  }

  function getSessionId() {
    try {
      let id = sessionStorage.getItem(SESSION_KEY);
      if (!id) {
        id = 's_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
        sessionStorage.setItem(SESSION_KEY, id);
      }
      return id;
    } catch (_) {
      return 's_' + Math.random().toString(36).slice(2, 12);
    }
  }

  let progress = loadProgress();
  const sessionId = getSessionId();

  // ==================== WEB AUDIO SYNTHESIZER ====================
  const SFX = {
    ctx: null,
    muted: false,
    lastCreak: 0,

    unlock() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch (_) {}
    },

    tone(freq1, freq2, dur, type = 'triangle', vol = 0.12, delay = 0) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq1, now);
      if (freq2 !== freq1) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(25, freq2), now + dur);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    },

    noise(dur, vol = 0.08, cutoff = 1000) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const bufSize = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(cutoff, now);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now);
    },

    play(name) {
      if (this.muted) return;
      this.unlock();
      if (!this.ctx) return;
      switch (name) {
        case 'jump':
          this.tone(260, 520, 0.12, 'triangle', 0.11);
          break;
        case 'land':
          this.tone(130, 65, 0.08, 'sine', 0.09);
          break;
        case 'anchor':
          this.tone(180, 120, 0.09, 'square', 0.06);
          break;
        case 'creak': {
          const t = performance.now();
          if (t - this.lastCreak < 280) return;
          this.lastCreak = t;
          this.tone(190 + Math.random() * 40, 150, 0.07, 'sawtooth', 0.025);
          break;
        }
        case 'chat':
          this.tone(520, 780, 0.08, 'sine', 0.09);
          this.tone(780, 920, 0.08, 'sine', 0.07, 0.05);
          break;
        case 'checkpoint':
          this.tone(440, 440, 0.11, 'triangle', 0.1, 0);
          this.tone(554, 554, 0.11, 'triangle', 0.1, 0.08);
          this.tone(659, 880, 0.22, 'triangle', 0.12, 0.16);
          break;
        case 'revive':
          this.tone(330, 660, 0.14, 'triangle', 0.12, 0);
          this.tone(523, 1046, 0.2, 'sine', 0.11, 0.09);
          break;
        case 'hurt':
          this.tone(240, 85, 0.22, 'sawtooth', 0.13);
          this.noise(0.14, 0.08, 700);
          break;
        case 'death':
          this.tone(220, 70, 0.35, 'sawtooth', 0.14);
          this.noise(0.28, 0.1, 500);
          break;
        case 'lever':
          this.tone(300, 460, 0.09, 'square', 0.07);
          this.tone(460, 620, 0.12, 'triangle', 0.09, 0.06);
          break;
        case 'gate':
          this.tone(160, 240, 0.28, 'sawtooth', 0.08);
          this.tone(320, 640, 0.3, 'triangle', 0.1, 0.12);
          break;
        case 'row':
          this.noise(0.12, 0.07, 650);
          this.tone(190, 120, 0.1, 'sine', 0.07);
          break;
        case 'shoot':
          this.tone(620, 180, 0.1, 'square', 0.07);
          break;
        case 'hit':
          this.tone(160, 90, 0.09, 'sawtooth', 0.09);
          break;
        case 'explosion':
          this.noise(0.38, 0.16, 600);
          this.tone(120, 40, 0.38, 'sawtooth', 0.14);
          break;
        case 'crumble':
          this.noise(0.18, 0.07, 450);
          break;
        case 'lightningWarn':
          this.tone(880, 1020, 0.12, 'sine', 0.05);
          break;
        case 'lightning':
          this.noise(0.28, 0.16, 1900);
          this.tone(180, 55, 0.25, 'sawtooth', 0.1);
          break;
        case 'switch':
          this.tone(380, 540, 0.08, 'square', 0.07);
          break;
        case 'swap':
          this.tone(420, 630, 0.09, 'triangle', 0.08);
          this.tone(630, 420, 0.09, 'triangle', 0.08, 0.07);
          break;
        case 'win':
          this.tone(523, 523, 0.12, 'triangle', 0.11, 0);
          this.tone(659, 659, 0.12, 'triangle', 0.11, 0.1);
          this.tone(784, 784, 0.14, 'triangle', 0.12, 0.2);
          this.tone(1046, 1046, 0.35, 'triangle', 0.14, 0.32);
          break;
      }
    }
  };

  elBtnMute.addEventListener('click', () => {
    SFX.muted = !SFX.muted;
    elBtnMute.textContent = SFX.muted ? '🔇' : '🔊';
    if (!SFX.muted) SFX.play('chat');
  });

  // Unlock Web Audio on first user interaction
  window.addEventListener('pointerdown', () => SFX.unlock(), { passive: true });
  window.addEventListener('keydown', () => SFX.unlock(), { passive: true });

  // ==================== TOUCH DETECTION & INPUT ====================
  const isTouchDevice =
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

  if (isTouchDevice) {
    document.body.classList.add('is-touch');
    elHomeHint.innerHTML = 'Touch: <strong>Left Joystick</strong> Move · <strong>Jump</strong> &amp; <strong>Action</strong> buttons';
  }

  const keys = new Set();
  const touchState = {
    joyId: null,
    joyX: 0,
    joyY: 0,
    jump: false,
    action: false
  };
  const mouseWorld = { x: VW * 0.6, y: VH * 0.5, down: false, active: false };
  let lastLocalP2KeyTime = 0;

  window.addEventListener('keydown', (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    keys.add(code);
    if (net.mode === 'local' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftRight', 'Enter'].includes(code)) {
      lastLocalP2KeyTime = performance.now();
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    mouseWorld.down = false;
  });

  // Pointer aim & fire on canvas (matches letterboxed VW×VH scale accurately)
  function updateMouseWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = Math.min(rect.width / VW, rect.height / VH);
    const ox = (rect.width - VW * scale) / 2;
    const oy = (rect.height - VH * scale) / 2;
    mouseWorld.x = clamp((clientX - rect.left - ox) / scale, 0, VW);
    mouseWorld.y = clamp((clientY - rect.top - oy) / scale, 0, VH);
    mouseWorld.active = true;
  }

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') updateMouseWorld(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      updateMouseWorld(e.clientX, e.clientY);
      mouseWorld.down = true;
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') mouseWorld.down = false;
  });

  // Virtual Joystick (multi-touch pointer tracking)
  const JOY_MAX = 36;
  function updateJoystick(clientX, clientY) {
    const rect = elJoyZone.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > JOY_MAX) {
      dx = (dx / d) * JOY_MAX;
      dy = (dy / d) * JOY_MAX;
    }
    touchState.joyX = clamp(dx / JOY_MAX, -1, 1);
    touchState.joyY = clamp(dy / JOY_MAX, -1, 1);
    elJoyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  elJoyZone.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    touchState.joyId = e.pointerId;
    try { elJoyZone.setPointerCapture(e.pointerId); } catch (_) {}
    updateJoystick(e.clientX, e.clientY);
  });
  elJoyZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== touchState.joyId) return;
    e.preventDefault();
    updateJoystick(e.clientX, e.clientY);
  });
  function releaseJoy(e) {
    if (e.pointerId !== touchState.joyId) return;
    touchState.joyId = null;
    touchState.joyX = 0;
    touchState.joyY = 0;
    elJoyKnob.style.transform = 'translate(0px, 0px)';
  }
  elJoyZone.addEventListener('pointerup', releaseJoy);
  elJoyZone.addEventListener('pointercancel', releaseJoy);

  function bindTouchButton(el, prop) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      touchState[prop] = true;
      el.classList.add('pressed');
    });
    const up = (e) => {
      e.preventDefault();
      touchState[prop] = false;
      el.classList.remove('pressed');
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  bindTouchButton(elBtnTouchJump, 'jump');
  bindTouchButton(elBtnTouchAction, 'action');

  function makeEmptyInput() {
    return {
      left: false, right: false, up: false, down: false,
      jump: false, jumpPressed: false,
      action: false, actionPressed: false,
      fire: false,
      aimX: VW * 0.65, aimY: VH * 0.48
    };
  }

  function encodeInput(inp) {
    let m = 0;
    if (inp.left) m |= IN_LEFT;
    if (inp.right) m |= IN_RIGHT;
    if (inp.up) m |= IN_UP;
    if (inp.down) m |= IN_DOWN;
    if (inp.jump) m |= IN_JUMP;
    if (inp.action) m |= IN_ACTION;
    if (inp.fire) m |= IN_FIRE;
    return { m, ax: r0(inp.aimX), ay: r0(inp.aimY) };
  }

  function decodeInput(pkt, prev) {
    const m = (pkt && pkt.m) || 0;
    const jump = Boolean(m & IN_JUMP);
    const action = Boolean(m & IN_ACTION);
    return {
      left: Boolean(m & IN_LEFT),
      right: Boolean(m & IN_RIGHT),
      up: Boolean(m & IN_UP),
      down: Boolean(m & IN_DOWN),
      jump,
      jumpPressed: jump && (!prev || !prev.jump),
      action,
      actionPressed: action && (!prev || !prev.action),
      fire: Boolean(m & IN_FIRE),
      aimX: Number.isFinite(pkt && pkt.ax) ? pkt.ax : VW * 0.65,
      aimY: Number.isFinite(pkt && pkt.ay) ? pkt.ay : VH * 0.48
    };
  }

  function sampleKeyboardPrimary(prev, separateArrows) {
    const left = keys.has('KeyA') || touchState.joyX < -0.28 || (!separateArrows && keys.has('ArrowLeft'));
    const right = keys.has('KeyD') || touchState.joyX > 0.28 || (!separateArrows && keys.has('ArrowRight'));
    const up = keys.has('KeyW') || touchState.joyY < -0.35 || (!separateArrows && keys.has('ArrowUp'));
    const down = keys.has('KeyS') || touchState.joyY > 0.35 || (!separateArrows && keys.has('ArrowDown'));
    const jump = keys.has('KeyW') || touchState.jump || (!separateArrows && keys.has('ArrowUp'));
    const action = keys.has('Space') || keys.has('KeyE') || keys.has('ShiftLeft') || touchState.action || mouseWorld.down;
    const fire = mouseWorld.down || keys.has('KeyF');

    let aimX = mouseWorld.x;
    let aimY = mouseWorld.y;
    if (isTouchDevice && (Math.abs(touchState.joyX) > 0.15 || Math.abs(touchState.joyY) > 0.15)) {
      aimX = VW * 0.5 + touchState.joyX * 260;
      aimY = VH * 0.5 + touchState.joyY * 180;
    } else if (!mouseWorld.active) {
      aimX = VW * 0.72;
      aimY = VH * 0.45;
    }

    return {
      left, right, up, down,
      jump, jumpPressed: jump && (!prev || !prev.jump),
      action, actionPressed: action && (!prev || !prev.action),
      fire,
      aimX, aimY
    };
  }

  function sampleKeyboardP2Local(prev) {
    const left = keys.has('ArrowLeft');
    const right = keys.has('ArrowRight');
    const up = keys.has('ArrowUp');
    const down = keys.has('ArrowDown');
    const jump = keys.has('ArrowUp');
    const action = keys.has('ShiftRight') || keys.has('Enter');
    return {
      left, right, up, down,
      jump, jumpPressed: jump && (!prev || !prev.jump),
      action, actionPressed: action && (!prev || !prev.action),
      fire: action,
      aimX: mouseWorld.active ? mouseWorld.x : VW * 0.72,
      aimY: mouseWorld.active ? mouseWorld.y : VH * 0.45
    };
  }

  // ==================== NETWORKING STATE (SOCKET.IO) ====================
  const net = {
    socket: null,
    mode: 'none', // 'none' | 'online' | 'local'
    role: 1,      // 1 = P1 Blue (host), 2 = P2 Orange (guest)
    roomCode: '',
    hostUnlockedLevel: progress.unlockedLevel,
    pausedByDisconnect: false,
    connected: false,
    lastInputSentAt: 0,
    lastInputMask: -1,
    lastStateSentAt: 0,
    lastStateRecvAt: 0,
    remoteInput: makeEmptyInput(),
    remoteStateTarget: null,
    remoteStateCurrent: null
  };

  let appPhase = 'home'; // 'home' | 'lobby' | 'level_select' | 'playing' | 'victory'
  let currentLevel = 1;
  let swapRolesFlag = false; // for L2 & L4

  function initSocket() {
    if (net.socket) return net.socket;
    if (typeof window.io !== 'function') {
      return null;
    }
    const socket = window.io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 4000
    });

    socket.on('connect', () => {
      net.connected = true;
      updateNetBadge();
      // Auto-rejoin room after transient mobile drop
      if (net.mode === 'online' && net.roomCode) {
        socket.emit('joinRoom', { code: net.roomCode, sessionId }, (res) => {
          if (res && res.ok) {
            net.role = res.role;
            if (res.room && res.room.p1Connected && res.room.p2Connected) {
              net.pausedByDisconnect = false;
              elScreenDisconnect.classList.add('hidden');
              showToast('Reconnected!');
            }
          }
        });
      }
    });

    socket.on('disconnect', () => {
      net.connected = false;
      updateNetBadge();
      if (net.mode === 'online' && net.roomCode && appPhase !== 'home') {
        elDisconnectTitle.textContent = 'Connection lost — Reconnecting...';
        elDisconnectSub.textContent = 'Waiting for signal. Auto-reconnect is active.';
        elScreenDisconnect.classList.remove('hidden');
        net.pausedByDisconnect = true;
      }
    });

    socket.on('roomReady', (data) => {
      if (data && data.room) {
        net.hostUnlockedLevel = data.room.hostUnlockedLevel || net.hostUnlockedLevel;
        net.roomCode = data.room.code;
        net.pausedByDisconnect = false;
        elScreenDisconnect.classList.add('hidden');
      }
      SFX.play('checkpoint');
      showToast('Partner connected! Room locked (2/2).');
      openLevelSelectUI();
    });

    socket.on('roomUpdated', (data) => {
      if (data && data.room) {
        net.hostUnlockedLevel = data.room.hostUnlockedLevel || net.hostUnlockedLevel;
        if (appPhase === 'level_select') renderLevelGrid();
      }
    });

    socket.on('levelStarted', (data) => {
      const lvl = clamp(Number(data && data.level) || 1, 1, MAX_LEVEL);
      startGameLevel(lvl);
    });

    socket.on('levelSelectOpened', (data) => {
      if (data && data.room) {
        net.hostUnlockedLevel = data.room.hostUnlockedLevel || net.hostUnlockedLevel;
      }
      openLevelSelectUI();
    });

    socket.on('levelRestarted', (data) => {
      const lvl = clamp(Number(data && data.level) || currentLevel, 1, MAX_LEVEL);
      startGameLevel(lvl);
      showToast('Level restarted');
    });

    socket.on('rolesSwapped', () => {
      swapRolesFlag = !swapRolesFlag;
      SFX.play('swap');
      updateHudRoleHint();
      showToast('Roles swapped!');
    });

    socket.on('quickChat', (data) => {
      if (!data || !QUICK_CHATS[data.id]) return;
      spawnChatBubble(data.role === 2 ? 1 : 0, data.id);
    });

    // Host receives compact P2 input
    socket.on('in', (pkt) => {
      if (net.role === 1) {
        net.remoteInput = decodeInput(pkt, net.remoteInput);
      }
    });

    // Guest receives compact authoritative world snapshot
    socket.on('st', (pkt) => {
      if (net.role === 2 && pkt) {
        net.lastStateRecvAt = performance.now();
        net.remoteStateTarget = pkt;
        if (!net.remoteStateCurrent) {
          net.remoteStateCurrent = JSON.parse(JSON.stringify(pkt));
        }
        updateNetBadge();
      }
    });

    // Reliable SFX / gameplay events
    socket.on('ev', (ev) => {
      if (!ev) return;
      if (ev.type === 'sfx' && ev.name) {
        SFX.play(ev.name);
      } else if (ev.type === 'shake') {
        cam.shake = Math.max(cam.shake, ev.amt || 6);
      } else if (ev.type === 'burst') {
        spawnParticles(ev.x, ev.y, ev.color || '#fff', ev.count || 10, ev.speed || 180);
      } else if (ev.type === 'checkpoint') {
        SFX.play('checkpoint');
        showToast('Checkpoint saved!');
      } else if (ev.type === 'revive') {
        SFX.play('revive');
        showToast('Partner revived!');
      } else if (ev.type === 'levelComplete') {
        handleLevelCompleteUI(ev.level || currentLevel);
      }
    });

    socket.on('partnerDisconnected', () => {
      net.pausedByDisconnect = true;
      elDisconnectTitle.textContent = 'Partner disconnected — Waiting to reconnect...';
      elDisconnectSub.textContent = 'Auto-reconnect active (60s grace window). Game paused safely.';
      elScreenDisconnect.classList.remove('hidden');
    });

    socket.on('partnerReconnected', () => {
      net.pausedByDisconnect = false;
      elScreenDisconnect.classList.add('hidden');
      SFX.play('revive');
      showToast('Partner reconnected!');
    });

    socket.on('partnerTimedOut', () => {
      net.pausedByDisconnect = false;
      elScreenDisconnect.classList.add('hidden');
      showToast('Partner timed out. Returning to lobby.');
      if (net.mode === 'online') {
        showLobbyUI(net.roomCode);
      }
    });

    socket.on('partnerLeft', () => {
      net.pausedByDisconnect = false;
      elScreenDisconnect.classList.add('hidden');
      showToast('Partner left the room.');
      if (net.mode === 'online') {
        showLobbyUI(net.roomCode);
      }
    });

    net.socket = socket;
    return socket;
  }

  function emitEvent(ev) {
    if (net.mode === 'online' && net.socket && net.socket.connected) {
      net.socket.emit('ev', ev);
    }
  }

  function updateNetBadge() {
    if (net.mode !== 'online') {
      elNetBadge.classList.add('hidden');
      return;
    }
    elNetBadge.classList.remove('hidden');
    elNetBadge.classList.remove('lag', 'bad');
    if (!net.connected) {
      elNetBadge.classList.add('bad');
      elNetText.textContent = 'Offline';
    } else if (net.role === 2 && net.lastStateRecvAt > 0) {
      const gap = performance.now() - net.lastStateRecvAt;
      if (gap > 550) {
        elNetBadge.classList.add('lag');
        elNetText.textContent = 'Slow';
      } else {
        elNetText.textContent = 'Online';
      }
    } else {
      elNetText.textContent = `Room ${net.roomCode}`;
    }
  }

  // ==================== UI NAVIGATION ====================
  function hideAllScreens() {
    elScreenHome.classList.add('hidden');
    elScreenLobby.classList.add('hidden');
    elScreenLevelSelect.classList.add('hidden');
    elScreenVictory.classList.add('hidden');
    elScreenDisconnect.classList.add('hidden');
  }

  function setGameplayChrome(show) {
    elHud.classList.toggle('hidden', !show);
    elQCWrap.classList.toggle('hidden', !show);
    elTouchControls.classList.toggle('hidden', !(show && isTouchDevice));
    if (!show) {
      elQCMenu.classList.add('hidden');
      elBtnQC.setAttribute('aria-expanded', 'false');
    }
    updateNetBadge();
  }

  function showHomeUI() {
    appPhase = 'home';
    hideAllScreens();
    setGameplayChrome(false);
    elScreenHome.classList.remove('hidden');
    elHomeError.classList.add('hidden');
    net.pausedByDisconnect = false;
  }

  function showLobbyUI(code) {
    appPhase = 'lobby';
    hideAllScreens();
    setGameplayChrome(false);
    elLobbyCode.textContent = code;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${code}`;
    elShareLink.value = shareUrl;
    elScreenLobby.classList.remove('hidden');
  }

  function renderLevelGrid() {
    elLevelGrid.innerHTML = '';
    const isHost = net.mode === 'local' || net.role === 1;
    const unlocked = net.mode === 'local'
      ? Math.max(progress.unlockedLevel, 1)
      : Math.max(net.hostUnlockedLevel, 1);

    for (const meta of LEVEL_META) {
      const isUnlocked = meta.id <= unlocked;
      const isDone = progress.completedLevels.includes(meta.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lvl-tile ${isDone ? 'completed' : isUnlocked ? 'unlocked' : 'locked'}`;
      btn.disabled = !isUnlocked || !isHost;
      btn.innerHTML = `
        <span class="lvl-badge">${isDone ? '★' : isUnlocked ? '▶' : '🔒'}</span>
        <span class="lvl-num">Level ${meta.id}</span>
        <span class="lvl-name">${meta.name}</span>
        <span class="lvl-tag">${meta.tag}</span>
      `;
      if (isUnlocked && isHost) {
        btn.addEventListener('click', () => {
          SFX.unlock();
          SFX.play('lever');
          if (net.mode === 'online' && net.socket) {
            net.socket.emit('startLevel', { level: meta.id });
          } else {
            startGameLevel(meta.id);
          }
        });
      }
      elLevelGrid.appendChild(btn);
    }

    if (net.mode === 'local') {
      elLsRoomCode.textContent = 'LOCAL';
      elLsSub.innerHTML = 'Local Test Mode · Progress saved on this device';
      elLsWaitNote.textContent = 'WASD+Space moves P1 (Blue). Arrows+Shift moves P2 (Orange) — or let smart AI help!';
    } else {
      elLsRoomCode.textContent = net.roomCode;
      elLsSub.innerHTML = `Room <strong>${net.roomCode}</strong> · ${isHost ? 'You are Host (P1 Blue)' : 'Partner is Host (P1 Blue)'}`;
      elLsWaitNote.textContent = isHost
        ? 'Pick any unlocked level to start together!'
        : 'Waiting for Player 1 (Host) to choose a level...';
    }
  }

  function openLevelSelectUI() {
    appPhase = 'level_select';
    hideAllScreens();
    setGameplayChrome(false);
    renderLevelGrid();
    elScreenLevelSelect.classList.remove('hidden');
  }

  function handleLevelCompleteUI(levelId) {
    markLevelCompleted(levelId);
    appPhase = 'victory';
    SFX.play('win');
    elScreenVictory.classList.remove('hidden');
    elBtnQC.setAttribute('aria-expanded', 'false');
    elQCMenu.classList.add('hidden');
    const isFinal = levelId >= MAX_LEVEL;
    elVictoryTitle.textContent = isFinal ? 'You Escaped! Victory!' : `Level ${levelId} Complete!`;
    elVictorySub.textContent = isFinal
      ? 'You conquered all 6 cooperative levels together!'
      : `Level ${levelId + 1} (${LEVEL_META[levelId].name}) is now permanently unlocked!`;

    const isHost = net.mode === 'local' || net.role === 1;
    elBtnNextLevel.classList.toggle('hidden', isFinal || !isHost);
    elBtnVictoryLevels.textContent = isHost ? 'Level Select' : 'Level Select (Wait for Host)';
  }

  function showHomeError(msg) {
    elHomeError.textContent = msg;
    elHomeError.classList.remove('hidden');
  }

  // Room buttons
  elBtnCreate.addEventListener('click', () => {
    SFX.unlock();
    const socket = initSocket();
    if (!socket) {
      return showHomeError('Server not detected. Run "npm start" or try Local Test Mode!');
    }
    elHomeError.classList.add('hidden');
    elBtnCreate.disabled = true;
    const emitCreate = () => {
      socket.emit('createRoom', { sessionId, unlockedLevel: progress.unlockedLevel }, (res) => {
        elBtnCreate.disabled = false;
        if (!res || !res.ok) {
          return showHomeError((res && res.error) || 'Could not create room.');
        }
        net.mode = 'online';
        net.role = 1;
        net.roomCode = res.room.code;
        net.hostUnlockedLevel = res.room.hostUnlockedLevel;
        showLobbyUI(res.room.code);
      });
    };
    if (socket.connected) emitCreate();
    else {
      socket.once('connect', emitCreate);
      setTimeout(() => {
        if (!socket.connected) {
          elBtnCreate.disabled = false;
          showHomeError('Cannot reach server. Start "node server.js" or use Local Test Mode.');
        }
      }, 4000);
    }
  });

  function joinRoomByCode(rawCode) {
    SFX.unlock();
    const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
    if (code.length !== 4) {
      return showHomeError('Enter a 4-digit room code (e.g., 4829).');
    }
    const socket = initSocket();
    if (!socket) {
      return showHomeError('Server not detected. Run "npm start" or try Local Test Mode!');
    }
    elHomeError.classList.add('hidden');
    elBtnJoin.disabled = true;
    const emitJoin = () => {
      socket.emit('joinRoom', { code, sessionId }, (res) => {
        elBtnJoin.disabled = false;
        if (!res || !res.ok) {
          return showHomeError((res && res.error) || 'Could not join room.');
        }
        net.mode = 'online';
        net.role = res.role;
        net.roomCode = res.room.code;
        net.hostUnlockedLevel = res.room.hostUnlockedLevel || 1;
        if (res.room.phase === 'playing') {
          startGameLevel(res.room.currentLevel || 1);
        } else if (res.room.locked || res.room.playerCount === 2) {
          openLevelSelectUI();
        } else {
          showLobbyUI(res.room.code);
        }
      });
    };
    if (socket.connected) emitJoin();
    else {
      socket.once('connect', emitJoin);
      setTimeout(() => {
        if (!socket.connected) {
          elBtnJoin.disabled = false;
          showHomeError('Cannot reach server. Start "node server.js" or use Local Test Mode.');
        }
      }, 4000);
    }
  }

  elBtnJoin.addEventListener('click', () => joinRoomByCode(elInputCode.value));
  elInputCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinRoomByCode(elInputCode.value);
  });

  elBtnLocal.addEventListener('click', () => {
    SFX.unlock();
    net.mode = 'local';
    net.role = 1;
    net.roomCode = '';
    net.pausedByDisconnect = false;
    openLevelSelectUI();
  });

  elBtnCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(elShareLink.value);
      showToast('Room link copied!');
    } catch (_) {
      elShareLink.select();
      try { document.execCommand('copy'); } catch (__) {}
      showToast('Link selected — copy it!');
    }
  });

  function leaveCurrentRoom() {
    if (net.mode === 'online' && net.socket) {
      net.socket.emit('leaveRoom');
    }
    net.mode = 'none';
    net.roomCode = '';
    net.remoteStateTarget = null;
    net.remoteStateCurrent = null;
    showHomeUI();
  }

  elBtnLeaveLobby.addEventListener('click', leaveCurrentRoom);
  elBtnLeaveRoom.addEventListener('click', leaveCurrentRoom);
  elBtnDisconnectLeave.addEventListener('click', leaveCurrentRoom);

  elBtnMenu.addEventListener('click', () => {
    if (net.mode === 'online' && net.socket) {
      net.socket.emit('openLevelSelect');
    } else {
      openLevelSelectUI();
    }
  });

  elBtnRestart.addEventListener('click', () => {
    if (net.mode === 'online' && net.socket) {
      net.socket.emit('restartLevel');
    } else {
      startGameLevel(currentLevel);
    }
  });

  elBtnSwap.addEventListener('click', () => {
    if (net.mode === 'online' && net.socket) {
      net.socket.emit('swapRoles');
    } else {
      swapRolesFlag = !swapRolesFlag;
      SFX.play('swap');
      updateHudRoleHint();
      showToast('Roles swapped!');
    }
  });

  elBtnNextLevel.addEventListener('click', () => {
    const nextLvl = clamp(currentLevel + 1, 1, MAX_LEVEL);
    if (net.mode === 'online' && net.socket && net.role === 1) {
      net.socket.emit('startLevel', { level: nextLvl });
    } else {
      startGameLevel(nextLvl);
    }
  });

  elBtnVictoryLevels.addEventListener('click', () => {
    if (net.mode === 'online' && net.socket) {
      net.socket.emit('openLevelSelect');
    } else {
      openLevelSelectUI();
    }
  });

  // Quick Chat Menu
  elBtnQC.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = elQCMenu.classList.contains('hidden');
    elQCMenu.classList.toggle('hidden', !opening);
    elBtnQC.setAttribute('aria-expanded', String(opening));
  });

  elQCMenu.querySelectorAll('.qc-item').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.chat;
      elQCMenu.classList.add('hidden');
      elBtnQC.setAttribute('aria-expanded', 'false');
      if (net.mode === 'online' && net.socket && net.socket.connected) {
        net.socket.emit('quickChat', { id });
      } else {
        spawnChatBubble(0, id);
      }
    });
  });

  window.addEventListener('click', () => {
    if (!elQCMenu.classList.contains('hidden')) {
      elQCMenu.classList.add('hidden');
      elBtnQC.setAttribute('aria-expanded', 'false');
    }
  });

  // Pre-fill room code from ?room=XXXX link
  try {
    const params = new URLSearchParams(window.location.search);
    const roomParam = (params.get('room') || '').replace(/\D/g, '').slice(0, 4);
    if (roomParam.length === 4) {
      elInputCode.value = roomParam;
      showToast(`Room ${roomParam} ready — tap Join Room!`);
    }
  } catch (_) {}

  // ==================== WORLD, CAMERA, PARTICLES, CHAT ====================
  const cam = { x: 0, y: 0, shake: 0 };
  let particles = [];
  const chatBubbles = [null, null]; // [p1Bubble, p2Bubble]
  let worldTime = 0;
  let state = null;
  let prevIn1 = makeEmptyInput();
  let prevIn2 = makeEmptyInput();

  function spawnParticles(x, y, color, count = 10, speed = 160, gravity = 320) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        size: 3 + Math.random() * 4,
        color,
        g: gravity
      });
    }
    if (particles.length > 180) particles.splice(0, particles.length - 180);
  }

  function spawnChatBubble(playerIdx, id) {
    if (!QUICK_CHATS[id]) return;
    chatBubbles[playerIdx] = { id, timer: CHAT_DURATION, max: CHAT_DURATION };
    SFX.play('chat');
  }

  function createPlayer(idx, x, y) {
    return {
      idx,
      x, y,
      w: 28, h: 36,
      vx: 0, vy: 0,
      grounded: false,
      coyote: 0,
      facing: 1,
      anchored: false,
      pulling: false,
      ko: false,
      reviveTimer: 0,
      invuln: 0,
      fireCd: 0,
      anim: 0,
      color: idx === 0 ? '#2f80ed' : '#f27d26',
      dark: idx === 0 ? '#1b4f9c' : '#a84a0b',
      light: idx === 0 ? '#74b5ff' : '#ffb570',
      scarf: idx === 0 ? '#bae6fd' : '#fef08a',
      onPlatform: null,
      latchedToBoss: false
    };
  }

  function createRope(p0, p1) {
    const nodes = [];
    for (let i = 0; i < ROPE_NODES; i++) {
      const t = i / (ROPE_NODES - 1);
      const nx = lerp(p0.x + p0.w / 2, p1.x + p1.w / 2, t);
      const ny = lerp(p0.y + p0.h * 0.55, p1.y + p1.h * 0.55, t);
      nodes.push({ x: nx, y: ny, ox: nx, oy: ny });
    }
    return {
      nodes,
      restLen: ROPE_BASE_LEN,
      tension: 0
    };
  }

  function resetRopeToPlayers(s) {
    const p0 = s.players[0];
    const p1 = s.players[1];
    s.rope.restLen = ROPE_BASE_LEN;
    s.rope.tension = 0;
    for (let i = 0; i < s.rope.nodes.length; i++) {
      const t = i / (s.rope.nodes.length - 1);
      const nx = lerp(p0.x + p0.w / 2, p1.x + p1.w / 2, t);
      const ny = lerp(p0.y + p0.h * 0.55, p1.y + p1.h * 0.55, t);
      s.rope.nodes[i].x = nx;
      s.rope.nodes[i].y = ny;
      s.rope.nodes[i].ox = nx;
      s.rope.nodes[i].oy = ny;
    }
  }

  // ==================== LEVEL BUILDERS (ALL 6 LEVELS) ====================
  function buildLevel(id) {
    swapRolesFlag = false;
    chatBubbles[0] = null;
    chatBubbles[1] = null;
    particles = [];
    cam.shake = 0;

    if (id === 1) return buildLevel1Mountain();
    if (id === 2) return buildLevel2River();
    if (id === 3) return buildLevel3Skyscraper();
    if (id === 4) return buildLevel4Minecart();
    if (id === 5) return buildLevel5Ruins();
    return buildLevel6Boss();
  }

  // ---------- LEVEL 1: The Mountain Ascent ----------
  function buildLevel1Mountain() {
    const p0 = createPlayer(0, 80, 410);
    const p1 = createPlayer(1, 130, 410);
    return {
      level: 1,
      mode: 'platform',
      worldW: 3000,
      worldH: 760,
      killY: 720,
      gravity: 980,
      players: [p0, p1],
      rope: createRope(p0, p1),
      spawn: { x: 80, y: 410 },
      checkpointIdx: -1,
      wind: 0,
      windTimer: 2.5,
      windTarget: 0,
      restartTimer: 0,
      completed: false,
      gateOpen: false,
      platforms: [
        // Starting meadow cliff
        { x: 0, y: 460, w: 330, h: 280, kind: 'rock' },
        // Stepping ledges
        { x: 405, y: 425, w: 130, h: 26, kind: 'ledge' },
        { x: 590, y: 380, w: 140, h: 28, kind: 'crumble', state: 'solid', timer: 0, origY: 380 },
        { x: 785, y: 350, w: 200, h: 320, kind: 'rock' }, // Checkpoint 0
        // Steep mid-cliff
        { x: 1050, y: 315, w: 115, h: 24, kind: 'ledge' },
        { x: 1225, y: 270, w: 125, h: 24, kind: 'crumble', state: 'solid', timer: 0, origY: 270 },
        { x: 1410, y: 295, w: 120, h: 24, kind: 'crumble', state: 'solid', timer: 0, origY: 295 },
        { x: 1595, y: 265, w: 210, h: 420, kind: 'rock' }, // Checkpoint 1
        // Upper gap & wind ridge
        { x: 1875, y: 235, w: 120, h: 24, kind: 'ledge' },
        { x: 2065, y: 210, w: 140, h: 26, kind: 'crumble', state: 'solid', timer: 0, origY: 210 },
        { x: 2265, y: 250, w: 560, h: 460, kind: 'rock' } // Summit plateau
      ],
      spikes: [
        { x: 865, y: 334, w: 48, h: 16, dir: 'up' },
        { x: 1680, y: 249, w: 52, h: 16, dir: 'up' }
      ],
      checkpoints: [
        { x: 830, y: 350, active: false },
        { x: 1635, y: 265, active: false }
      ],
      levers: [
        { x: 2350, y: 250, pulled: false, timer: 0, id: 0 },
        { x: 2540, y: 250, pulled: false, timer: 0, id: 1 }
      ],
      gate: { x: 2645, y: 120, w: 28, h: 130, openProg: 0 },
      goal: { x: 2725, y: 250, w: 54, h: 72 },
      enemies: [],
      projectiles: [],
      debris: []
    };
  }

  // ---------- LEVEL 2: The River Crossing (Split-Role Boat) ----------
  function buildLevel2River() {
    const p0 = createPlayer(0, 440, 430);
    const p1 = createPlayer(1, 492, 430);
    const rocks = [
      { x: 250, y: -120, r: 30 }, { x: 700, y: -260, r: 34 },
      { x: 460, y: -480, r: 28 }, { x: 230, y: -690, r: 36 },
      { x: 650, y: -880, r: 32 }, { x: 420, y: -1080, r: 30 },
      { x: 740, y: -1300, r: 34 }, { x: 270, y: -1480, r: 36 },
      { x: 520, y: -1720, r: 32 }, { x: 320, y: -1940, r: 30 },
      { x: 680, y: -2160, r: 36 }, { x: 470, y: -2400, r: 34 },
      { x: 260, y: -2650, r: 30 }, { x: 720, y: -2860, r: 34 },
      { x: 500, y: -3080, r: 30 }
    ];
    const whirlpools = [
      { x: 560, y: -600, r: 58 },
      { x: 340, y: -1200, r: 62 },
      { x: 600, y: -1860, r: 60 },
      { x: 380, y: -2520, r: 64 }
    ];
    const enemies = [
      { x: 300, y: -360, baseX: 300, amp: 110, speed: 1.8, hp: 1, alive: true, r: 20, kind: 'croc' },
      { x: 610, y: -790, baseX: 610, amp: 120, speed: 2.0, hp: 1, alive: true, r: 20, kind: 'croc' },
      { x: 480, y: -1360, baseX: 480, amp: 160, speed: 2.2, hp: 2, alive: true, r: 22, kind: 'croc' },
      { x: 360, y: -1620, baseX: 360, amp: 130, speed: 2.1, hp: 1, alive: true, r: 20, kind: 'crate' },
      { x: 580, y: -2060, baseX: 580, amp: 150, speed: 2.3, hp: 2, alive: true, r: 22, kind: 'croc' },
      { x: 430, y: -2740, baseX: 430, amp: 170, speed: 2.5, hp: 2, alive: true, r: 22, kind: 'croc' },
      { x: 560, y: -2980, baseX: 560, amp: 140, speed: 2.4, hp: 1, alive: true, r: 20, kind: 'crate' }
    ];
    return {
      level: 2,
      mode: 'river',
      riverLeft: 135,
      riverRight: VW - 135,
      goalDist: 3320,
      players: [p0, p1],
      rope: createRope(p0, p1),
      boat: { x: VW / 2, y: 0, vx: 0, speed: 95, oarCooldown: 0, oarPulse: 0, hitCd: 0, angle: 0, w: 72, h: 108 },
      checkpointIdx: -1,
      checkpointDist: 0,
      checkpoints: [
        { dist: 1120, active: false },
        { dist: 2250, active: false }
      ],
      rocks,
      whirlpools,
      enemies,
      projectiles: [],
      restartTimer: 0,
      completed: false
    };
  }

  // ---------- LEVEL 3: The Skyscraper Climb (Vertical Platformer) ----------
  function buildLevel3Skyscraper() {
    const p0 = createPlayer(0, 260, 1280);
    const p1 = createPlayer(1, 320, 1280);
    return {
      level: 3,
      mode: 'platform',
      worldW: 960,
      worldH: 1500,
      killY: 1490,
      gravity: 990,
      players: [p0, p1],
      rope: createRope(p0, p1),
      spawn: { x: 260, y: 1280 },
      checkpointIdx: -1,
      wind: 0,
      windTimer: 0,
      windTarget: 0,
      restartTimer: 0,
      completed: false,
      gateOpen: true,
      platforms: [
        // Ground plaza
        { x: 100, y: 1320, w: 760, h: 190, kind: 'steel' },
        // Lower scaffolding (~95px vertical steps, comfortable solo & awesome with rope)
        { x: 540, y: 1225, w: 230, h: 24, kind: 'steel' },
        { x: 200, y: 1130, w: 240, h: 24, kind: 'steel' },
        { x: 430, y: 1035, w: 170, h: 24, kind: 'crane', origX: 430, origY: 1035, ampX: 140, ampY: 0, speed: 1.35, phase: 0 },
        // Checkpoint 0 balcony
        { x: 150, y: 940, w: 270, h: 28, kind: 'steel' },
        // Mid climb
        { x: 510, y: 845, w: 220, h: 24, kind: 'steel' },
        { x: 240, y: 745, w: 155, h: 24, kind: 'crane', origX: 240, origY: 745, ampX: 0, ampY: 45, speed: 1.5, phase: 1.2 },
        { x: 470, y: 650, w: 150, h: 24, kind: 'crumble', state: 'solid', timer: 0, origY: 650 },
        // Checkpoint 1 balcony
        { x: 600, y: 555, w: 250, h: 28, kind: 'steel' },
        // Upper exterior climb
        { x: 320, y: 460, w: 190, h: 24, kind: 'steel' },
        { x: 150, y: 365, w: 155, h: 24, kind: 'crane', origX: 150, origY: 365, ampX: 170, ampY: 0, speed: 1.7, phase: 0.6 },
        { x: 530, y: 270, w: 135, h: 24, kind: 'crumble', state: 'solid', timer: 0, origY: 270 },
        // Rooftop Helipad
        { x: 240, y: 175, w: 480, h: 36, kind: 'steel' }
      ],
      spikes: [
        { x: 625, y: 1209, w: 58, h: 16, dir: 'up' },
        { x: 245, y: 1114, w: 52, h: 16, dir: 'up' },
        { x: 590, y: 829, w: 58, h: 16, dir: 'up' },
        { x: 385, y: 444, w: 52, h: 16, dir: 'up' }
      ],
      checkpoints: [
        { x: 205, y: 940, active: false },
        { x: 790, y: 555, active: false }
      ],
      levers: [],
      gate: null,
      goal: { x: 480, y: 175, w: 58, h: 72 },
      enemies: [
        { x: 640, y: 920, baseX: 640, baseY: 920, amp: 130, speed: 1.9, r: 17, alive: true, kind: 'drone' },
        { x: 430, y: 710, baseX: 430, baseY: 710, amp: 160, speed: 2.2, r: 17, alive: true, kind: 'drone' },
        { x: 450, y: 390, baseX: 450, baseY: 390, amp: 200, speed: 2.4, r: 17, alive: true, kind: 'drone' }
      ],
      debris: [],
      debrisTimer: 2.2,
      projectiles: []
    };
  }

  // ---------- LEVEL 4: The Sunken Minecart (High-Speed Split-Role) ----------
  function buildLevel4Minecart() {
    const p0 = createPlayer(0, 190, 290);
    const p1 = createPlayer(1, 224, 290);
    // Two rails: lane 0 = upper (y=235), lane 1 = lower (y=365)
    const hazards = [
      { x: 740, lane: 1, kind: 'gap', w: 120, alive: true },
      { x: 1120, lane: 0, kind: 'bat', r: 22, hp: 1, alive: true },
      { x: 1460, lane: 0, kind: 'gap', w: 130, alive: true },
      { x: 1780, lane: 1, kind: 'stalactite', r: 24, hp: 1, alive: true },
      { x: 2140, lane: 1, kind: 'gap', w: 135, alive: true },
      { x: 2460, lane: 0, kind: 'bat', r: 22, hp: 1, alive: true },
      { x: 2750, lane: 0, kind: 'stalactite', r: 24, hp: 1, alive: true },
      { x: 3060, lane: 1, kind: 'gap', w: 140, alive: true },
      { x: 3360, lane: 0, kind: 'gap', w: 140, alive: true },
      { x: 3690, lane: 1, kind: 'bat', r: 22, hp: 1, alive: true },
      { x: 3960, lane: 0, kind: 'stalactite', r: 24, hp: 1, alive: true },
      { x: 4280, lane: 1, kind: 'gap', w: 145, alive: true },
      { x: 4600, lane: 0, kind: 'bat', r: 22, hp: 1, alive: true }
    ];
    return {
      level: 4,
      mode: 'minecart',
      goalDist: 4950,
      laneY: [235, 365],
      players: [p0, p1],
      rope: createRope(p0, p1),
      cart: { x: 0, lane: 1, visualY: 365, speed: 240, switchCd: 0, hitCd: 0, boost: false, brake: false },
      lanternAngle: -0.05,
      checkpointIdx: -1,
      checkpointDist: 0,
      checkpoints: [
        { dist: 1640, active: false },
        { dist: 3220, active: false }
      ],
      hazards,
      projectiles: [],
      restartTimer: 0,
      completed: false
    };
  }

  // ---------- LEVEL 5: The Stormy Bridge & Seesaw Ruins (Wind & Balance) ----------
  function buildLevel5Ruins() {
    const p0 = createPlayer(0, 70, 340);
    const p1 = createPlayer(1, 120, 340);
    return {
      level: 5,
      mode: 'platform',
      worldW: 3200,
      worldH: 760,
      killY: 710,
      gravity: 970,
      players: [p0, p1],
      rope: createRope(p0, p1),
      spawn: { x: 70, y: 340 },
      checkpointIdx: -1,
      wind: -60,
      windTimer: 2.0,
      windTarget: -145,
      stormMode: true,
      lightningTimer: 2.8,
      lightning: [], // { x, warnTimer, strikeTimer }
      restartTimer: 0,
      completed: false,
      gateOpen: true,
      platforms: [
        // Start floating ruin
        { x: 0, y: 390, w: 290, h: 55, kind: 'ruin' },
        // Seesaw 1
        { x: 380, y: 360, w: 210, h: 20, kind: 'seesaw', angle: 0, angVel: 0, cx: 485, cy: 370 },
        // Mid ruin
        { x: 675, y: 335, w: 190, h: 50, kind: 'ruin' },
        // Crumbling bridge chain
        { x: 945, y: 310, w: 115, h: 24, kind: 'crumble', state: 'solid', timer: 0, origY: 310 },
        { x: 1140, y: 280, w: 115, h: 24, kind: 'crumble', state: 'solid', timer: 0, origY: 280 },
        // Checkpoint 0 ruin
        { x: 1330, y: 310, w: 240, h: 55, kind: 'ruin' },
        // Wide swing gap + Seesaw 2
        { x: 1690, y: 300, w: 230, h: 20, kind: 'seesaw', angle: 0, angVel: 0, cx: 1805, cy: 310 },
        // Moving ruin slab
        { x: 2005, y: 270, w: 130, h: 24, kind: 'crane', origX: 2005, origY: 270, ampX: 0, ampY: 60, speed: 1.45, phase: 0.4 },
        // Checkpoint 1 ruin
        { x: 2215, y: 310, w: 230, h: 55, kind: 'ruin' },
        // Final seesaw gauntlet
        { x: 2530, y: 285, w: 200, h: 20, kind: 'seesaw', angle: 0, angVel: 0, cx: 2630, cy: 295 },
        // Storm altar finish
        { x: 2810, y: 265, w: 320, h: 65, kind: 'ruin' }
      ],
      spikes: [
        { x: 745, y: 319, w: 46, h: 16, dir: 'up' },
        { x: 2295, y: 294, w: 46, h: 16, dir: 'up' }
      ],
      checkpoints: [
        { x: 1390, y: 310, active: false },
        { x: 2255, y: 310, active: false }
      ],
      levers: [],
      gate: null,
      goal: { x: 2970, y: 265, w: 58, h: 72 },
      enemies: [],
      debris: [],
      projectiles: []
    };
  }

  // ---------- LEVEL 6: Rooftop Escape / Final Boss ----------
  function buildLevel6Boss() {
    const p0 = createPlayer(0, 180, 390);
    const p1 = createPlayer(1, 250, 390);
    return {
      level: 6,
      mode: 'boss',
      worldW: VW,
      worldH: VH,
      killY: VH + 80,
      gravity: 970,
      players: [p0, p1],
      rope: createRope(p0, p1),
      spawn: { x: 180, y: 390 },
      checkpointIdx: -1,
      wind: 0,
      windTimer: 0,
      windTarget: 0,
      restartTimer: 0,
      completed: false,
      platforms: [
        { x: 50, y: 445, w: 240, h: 120, kind: 'steel' },
        { x: 350, y: 445, w: 260, h: 120, kind: 'crumble', state: 'solid', timer: 0, origY: 445, regen: 2.6 },
        { x: 670, y: 445, w: 240, h: 120, kind: 'steel' },
        { x: 145, y: 350, w: 145, h: 20, kind: 'steel' },
        { x: 670, y: 350, w: 145, h: 20, kind: 'steel' },
        { x: 405, y: 285, w: 150, h: 20, kind: 'steel' }
      ],
      spikes: [
        { x: 96, y: 429, w: 42, h: 16, dir: 'up' },
        { x: 822, y: 429, w: 42, h: 16, dir: 'up' }
      ],
      checkpoints: [
        { x: 480, y: 445, active: false, phaseBased: true }
      ],
      boss: {
        x: VW / 2,
        y: 135,
        vx: 0,
        vy: 0,
        r: 56,
        hp: 100,
        maxHp: 100,
        phase: 1, // 1..3
        state: 'patrol', // 'patrol' | 'latchReady' | 'exposed' | 'dying' | 'dead'
        stateTimer: 2.6,
        latchPull: 0, // 0..1
        attackCd: 2.2,
        hitFlash: 0,
        latchX: VW / 2,
        latchY: 225,
        phaseCheckpointHit: false
      },
      projectiles: [],
      bossShots: [],
      enemies: [],
      levers: [],
      debris: []
    };
  }

  function startGameLevel(lvl) {
    currentLevel = clamp(lvl, 1, MAX_LEVEL);
    state = buildLevel(currentLevel);
    prevIn1 = makeEmptyInput();
    prevIn2 = makeEmptyInput();
    net.remoteInput = makeEmptyInput();
    net.remoteStateTarget = null;
    net.remoteStateCurrent = null;
    appPhase = 'playing';
    hideAllScreens();
    setGameplayChrome(true);
    elHudLevel.textContent = `L${currentLevel} · ${LEVEL_META[currentLevel - 1].short}`;
    updateHudRoleBadge();
    updateHudRoleHint();
    resetCameraImmediate();
  }

  function updateHudRoleBadge() {
    elHudRole.classList.remove('p1', 'p2', 'local');
    if (net.mode === 'local') {
      elHudRole.textContent = 'LOCAL';
      elHudRole.classList.add('local');
    } else if (net.role === 1) {
      elHudRole.textContent = 'P1';
      elHudRole.classList.add('p1');
    } else {
      elHudRole.textContent = 'P2';
      elHudRole.classList.add('p2');
    }
  }

  function updateHudRoleHint() {
    const isSplit = currentLevel === 2 || currentLevel === 4;
    elBtnSwap.classList.toggle('hidden', !isSplit);
    if (!isSplit) {
      if (currentLevel === 6) {
        elHudRoleHint.textContent = 'Hold Action near Boss Ring to Latch · Click/Action to Blast Core';
        elHudRoleHint.classList.remove('hidden');
      } else if (currentLevel === 1) {
        elHudRoleHint.textContent = 'Hold Action: Anchor / Pull Partner · Pull Both Levers';
        elHudRoleHint.classList.remove('hidden');
      } else {
        elHudRoleHint.classList.add('hidden');
      }
      return;
    }
    const myIdx = net.role === 2 ? 1 : 0;
    const isDriver = swapRolesFlag ? myIdx === 1 : myIdx === 0;
    elHudRoleHint.classList.remove('hidden');
    if (currentLevel === 2) {
      elHudRoleHint.textContent = isDriver
        ? 'Your Role: OAR (Action=Row · Click/Up=Fire)'
        : 'Your Role: STEER (Left/Right · Action/Click=Cannon)';
    } else if (currentLevel === 4) {
      elHudRoleHint.textContent = isDriver
        ? 'Your Role: RAILS (Left/Right=Speed · Up/Down=Switch)'
        : 'Your Role: LANTERN (Aim Light · Action/Click=Blast)';
    }
  }

  function resetCameraImmediate() {
    if (!state) return;
    if (state.mode === 'platform') {
      const mx = (state.players[0].x + state.players[1].x) / 2;
      const my = (state.players[0].y + state.players[1].y) / 2;
      cam.x = clamp(mx - VW / 2, 0, Math.max(0, state.worldW - VW));
      cam.y = clamp(my - VH / 2, 0, Math.max(0, state.worldH - VH));
    } else {
      cam.x = 0;
      cam.y = 0;
    }
  }

  // ==================== SMART AI HELPER (LOCAL TEST MODE ONLY) ====================
  function computeLocalAIP2(s, prev) {
    const inp = makeEmptyInput();
    const p0 = s.players[0];
    const p1 = s.players[1];

    if (s.mode === 'platform' || s.mode === 'boss') {
      if (p0.ko && !p1.ko) {
        // Rush to revive P1
        if (p0.x < p1.x - 16) inp.left = true;
        if (p0.x > p1.x + 16) inp.right = true;
        if (p0.y < p1.y - 30 && p1.grounded) inp.jump = true;
        inp.action = true;
      } else if (s.mode === 'boss' && s.boss && s.boss.state === 'latchReady' && !p0.latchedToBoss) {
        const dx = s.boss.latchX - (p1.x + p1.w / 2);
        if (dx < -20) inp.left = true;
        if (dx > 20) inp.right = true;
        if (Math.abs(dx) < 90 && p1.grounded) inp.jump = true;
        inp.action = true;
      } else if (s.mode === 'boss' && s.boss && s.boss.state === 'exposed') {
        inp.aimX = s.boss.x;
        inp.aimY = s.boss.y;
        inp.fire = true;
        inp.action = true;
      } else {
        // Follow P1 politely
        const targetX = p0.x + (s.level === 1 && p0.x > 2300 ? 185 : -42);
        if (targetX < p1.x - 24) inp.left = true;
        if (targetX > p1.x + 24) inp.right = true;
        if (p0.y < p1.y - 50 && p1.grounded && Math.abs(p0.x - p1.x) < 170) {
          inp.jump = true;
        }
        // Help pull P1 if P1 falls lower while P2 is grounded
        if (p0.y > p1.y + 85 && p1.grounded) {
          inp.action = true;
        }
        // Pull second lever in L1
        if (s.level === 1 && s.levers) {
          const lv = s.levers[1];
          if (lv && !lv.pulled && p0.x > 2280) {
            if (lv.x < p1.x - 18) inp.left = true;
            if (lv.x > p1.x + 18) inp.right = true;
          }
        }
      }
    } else if (s.mode === 'river') {
      // Gently steer away from closest rock
      const boat = s.boat;
      let steer = 0;
      for (const rock of s.rocks) {
        const sy = rock.y + boat.y + 410;
        if (sy > 120 && sy < 440 && Math.abs(rock.x - boat.x) < rock.r + 60) {
          steer = rock.x > boat.x ? -1 : 1;
          break;
        }
      }
      inp.left = steer < 0;
      inp.right = steer > 0;
      // Shoot nearest enemy
      const tgt = s.enemies.find((e) => e.alive && e.y + boat.y + 410 > 0 && e.y + boat.y + 410 < 380);
      if (tgt) {
        inp.aimX = tgt.x;
        inp.aimY = tgt.y + boat.y + 410;
        inp.action = true;
        inp.fire = true;
      }
    } else if (s.mode === 'minecart') {
      // Aim lantern ahead & shoot bats/stalactites
      const cart = s.cart;
      const ahead = s.hazards.find((h) => h.alive && h.kind !== 'gap' && h.x - cart.x > 60 && h.x - cart.x < 560);
      if (ahead) {
        inp.aimX = ahead.x - cart.x + 200;
        inp.aimY = s.laneY[ahead.lane];
        inp.action = true;
        inp.fire = true;
      } else {
        inp.aimX = 620;
        inp.aimY = s.laneY[cart.lane] - 20;
      }
    }

    inp.jumpPressed = inp.jump && (!prev || !prev.jump);
    inp.actionPressed = inp.action && (!prev || !prev.action);
    return inp;
  }

  // ==================== SHARED HEART & 5s REVIVE LOGIC ====================
  function triggerHurtPlayer(s, p, fallbackX, fallbackY) {
    if (p.ko || p.invuln > 0 || s.completed || s.restartTimer > 0) return;
    const other = s.players[p.idx === 0 ? 1 : 0];
    p.ko = true;
    p.reviveTimer = REVIVE_TIME;
    p.anchored = false;
    p.pulling = false;
    p.latchedToBoss = false;
    p.vx = 0;
    p.vy = -180;
    if (Number.isFinite(fallbackX)) p.x = fallbackX;
    if (Number.isFinite(fallbackY)) p.y = fallbackY;
    cam.shake = Math.max(cam.shake, 7);
    spawnParticles(p.x + p.w / 2, p.y + p.h / 2, p.color, 14, 190);
    SFX.play('hurt');
    emitEvent({ type: 'sfx', name: 'hurt' });
    emitEvent({ type: 'shake', amt: 7 });
    emitEvent({ type: 'burst', x: p.x + p.w / 2, y: p.y + p.h / 2, color: p.color, count: 14 });

    // If BOTH players are down simultaneously -> restart at last checkpoint!
    if (other.ko) {
      startTeamRestart(s);
    }
  }

  function startTeamRestart(s) {
    if (s.restartTimer > 0) return;
    s.restartTimer = 0.85;
    cam.shake = 12;
    SFX.play('death');
    emitEvent({ type: 'sfx', name: 'death' });
    emitEvent({ type: 'shake', amt: 12 });
    showToast('Respawning at checkpoint...');
  }

  function respawnAtCheckpoint(s) {
    s.restartTimer = 0;
    if (s.mode === 'platform') {
      const sp = s.spawn;
      s.players[0].x = sp.x;
      s.players[0].y = sp.y;
      s.players[1].x = sp.x + 48;
      s.players[1].y = sp.y;
      for (const p of s.players) {
        p.vx = 0; p.vy = 0; p.ko = false; p.reviveTimer = 0; p.invuln = 1.6;
        p.anchored = false; p.pulling = false; p.latchedToBoss = false;
      }
      for (const pl of s.platforms) {
        if (pl.kind === 'crumble') {
          pl.state = 'solid'; pl.timer = 0; pl.y = pl.origY;
        }
        if (pl.kind === 'seesaw') {
          pl.angle = 0; pl.angVel = 0;
        }
      }
      s.debris = [];
      if (s.lightning) s.lightning = [];
      resetRopeToPlayers(s);
      resetCameraImmediate();
    } else if (s.mode === 'river') {
      s.boat.x = VW / 2;
      s.boat.y = s.checkpointDist;
      s.boat.vx = 0;
      s.boat.speed = 95;
      s.boat.hitCd = 1.6;
      for (const p of s.players) {
        p.ko = false; p.reviveTimer = 0; p.invuln = 1.6;
      }
      s.projectiles = [];
    } else if (s.mode === 'minecart') {
      s.cart.x = s.checkpointDist;
      s.cart.lane = 1;
      s.cart.visualY = s.laneY[1];
      s.cart.speed = 230;
      s.cart.hitCd = 1.6;
      for (const p of s.players) {
        p.ko = false; p.reviveTimer = 0; p.invuln = 1.6;
      }
      s.projectiles = [];
    } else if (s.mode === 'boss') {
      // Rebuild full arena keeping current boss phase checkpoint if reached
      const phase = s.boss.phase;
      const fresh = buildLevel6Boss();
      fresh.boss.phase = phase;
      fresh.boss.hp = phase === 3 ? 34 : phase === 2 ? 67 : 100;
      fresh.boss.state = 'patrol';
      fresh.boss.stateTimer = 1.8;
      fresh.players[0].invuln = 1.6;
      fresh.players[1].invuln = 1.6;
      state = fresh;
    }
  }

  function updateReviveSystem(s, dt) {
    const p0 = s.players[0];
    const p1 = s.players[1];
    for (const p of s.players) {
      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    }

    if (p0.ko && p1.ko) {
      startTeamRestart(s);
      return;
    }

    const down = p0.ko ? p0 : p1.ko ? p1 : null;
    const up = p0.ko ? p1 : p1.ko ? p0 : null;
    if (!down || !up) return;

    down.reviveTimer -= dt;
    const d = dist(
      down.x + down.w / 2, down.y + down.h / 2,
      up.x + up.w / 2, up.y + up.h / 2
    );

    const reviveDist = s.mode === 'river' || s.mode === 'minecart' ? 999 : 46;
    const canVehicleRevive = (s.mode === 'river' || s.mode === 'minecart') &&
      (up._in && up._in.actionPressed);

    if (d < reviveDist || canVehicleRevive) {
      down.ko = false;
      down.reviveTimer = 0;
      down.invuln = 1.6;
      down.vy = -210;
      spawnParticles(down.x + down.w / 2, down.y + down.h / 2, '#10b981', 18, 210);
      SFX.play('revive');
      emitEvent({ type: 'revive' });
      emitEvent({ type: 'burst', x: down.x + down.w / 2, y: down.y + down.h / 2, color: '#10b981', count: 18 });
      showToast('Partner revived!');
      return;
    }

    if (down.reviveTimer <= 0) {
      startTeamRestart(s);
    }
  }

  function updateHudHeart() {
    if (!state) return;
    const p0 = state.players[0];
    const p1 = state.players[1];
    const down = p0.ko ? p0 : p1.ko ? p1 : null;
    if (down) {
      elHudHeart.classList.add('reviving');
      elHeartText.textContent = `${Math.max(0, down.reviveTimer).toFixed(1)}s`;
    } else {
      elHudHeart.classList.remove('reviving');
      elHeartText.textContent = '1';
    }
  }

  // ==================== VERLET DYNAMIC ROPE PHYSICS ====================
  function updateRope(s, dt) {
    const p0 = s.players[0];
    const p1 = s.players[1];
    const rope = s.rope;
    const nodes = rope.nodes;

    const a0x = p0.x + p0.w / 2;
    const a0y = p0.y + p0.h * 0.55;
    const a1x = p1.x + p1.w / 2;
    const a1y = p1.y + p1.h * 0.55;

    // Pulling shortens rest length smoothly so grounded/higher player can hoist partner!
    const someonePulling = (p0.pulling && !p0.ko) || (p1.pulling && !p1.ko);
    if (someonePulling) {
      rope.restLen = Math.max(ROPE_MIN_LEN, rope.restLen - 165 * dt);
    } else {
      rope.restLen = Math.min(ROPE_BASE_LEN, rope.restLen + 115 * dt);
    }

    // Verlet integration on interior nodes
    const grav = (s.gravity || 960) * 0.72;
    for (let i = 1; i < nodes.length - 1; i++) {
      const n = nodes[i];
      const vx = (n.x - n.ox) * 0.96;
      const vy = (n.y - n.oy) * 0.96;
      n.ox = n.x;
      n.oy = n.y;
      n.x += vx + (s.wind || 0) * 0.25 * dt * dt * 15;
      n.y += vy + grav * dt * dt;
    }

    // Pin rope ends to players
    nodes[0].x = a0x; nodes[0].y = a0y;
    nodes[nodes.length - 1].x = a1x; nodes[nodes.length - 1].y = a1y;

    const segLen = rope.restLen / (nodes.length - 1);
    for (let iter = 0; iter < 5; iter++) {
      nodes[0].x = a0x; nodes[0].y = a0y;
      nodes[nodes.length - 1].x = a1x; nodes[nodes.length - 1].y = a1y;
      for (let i = 0; i < nodes.length - 1; i++) {
        const na = nodes[i];
        const nb = nodes[i + 1];
        const dx = nb.x - na.x;
        const dy = nb.y - na.y;
        const d = Math.hypot(dx, dy) || 0.001;
        const diff = (d - segLen) / d;
        if (i === 0) {
          nb.x -= dx * diff; nb.y -= dy * diff;
        } else if (i === nodes.length - 2) {
          na.x += dx * diff; na.y += dy * diff;
        } else {
          na.x += dx * diff * 0.5; na.y += dy * diff * 0.5;
          nb.x -= dx * diff * 0.5; nb.y -= dy * diff * 0.5;
        }
      }
    }

    // Player-to-player spring/tether constraint (anchor increases effective mass!)
    const dx = a1x - a0x;
    const dy = a1y - a0y;
    const curDist = Math.hypot(dx, dy) || 0.001;
    rope.tension = clamp((curDist - rope.restLen * 0.45) / (ROPE_MAX_LEN - rope.restLen * 0.45), 0, 1);

    if (curDist > rope.restLen) {
      const nx = dx / curDist;
      const ny = dy / curDist;
      const excess = curDist - rope.restLen;

      // Inverse masses: anchored player holds steady, KO player is lighter to reel in!
      const invM0 = p0.anchored ? 0.08 : p0.ko ? 1.55 : 1.0;
      const invM1 = p1.anchored ? 0.08 : p1.ko ? 1.55 : 1.0;
      const invSum = invM0 + invM1;

      const corr = Math.min(excess, 28) * 0.52;
      p0.x += nx * corr * (invM0 / invSum);
      p0.y += ny * corr * (invM0 / invSum);
      p1.x -= nx * corr * (invM1 / invSum);
      p1.y -= ny * corr * (invM1 / invSum);

      // Velocity spring pull (enables pendulum swinging!)
      const kPull = someonePulling ? 16 : 9.5;
      p0.vx += nx * excess * kPull * (invM0 / invSum) * dt * 6;
      p0.vy += ny * excess * kPull * (invM0 / invSum) * dt * 6;
      p1.vx -= nx * excess * kPull * (invM1 / invSum) * dt * 6;
      p1.vy -= ny * excess * kPull * (invM1 / invSum) * dt * 6;

      // Damp outward relative velocity when taut
      const rvx = p1.vx - p0.vx;
      const rvy = p1.vy - p0.vy;
      const relAlong = rvx * nx + rvy * ny;
      if (relAlong > 0) {
        const damp = 0.65;
        p0.vx += nx * relAlong * damp * (invM0 / invSum);
        p0.vy += ny * relAlong * damp * (invM0 / invSum);
        p1.vx -= nx * relAlong * damp * (invM1 / invSum);
        p1.vy -= ny * relAlong * damp * (invM1 / invSum);
      }

      if (rope.tension > 0.86) {
        SFX.play('creak');
      }
    }

    // Hard safety cap so players never tear off-screen from each other
    if (curDist > ROPE_MAX_LEN) {
      const nx = dx / curDist;
      const ny = dy / curDist;
      const ov = curDist - ROPE_MAX_LEN;
      const invM0 = p0.anchored ? 0.1 : p0.ko ? 1.8 : 1.0;
      const invM1 = p1.anchored ? 0.1 : p1.ko ? 1.8 : 1.0;
      const sInv = invM0 + invM1;
      p0.x += nx * ov * (invM0 / sInv);
      p0.y += ny * ov * (invM0 / sInv);
      p1.x -= nx * ov * (invM1 / sInv);
      p1.y -= ny * ov * (invM1 / sInv);
    }
  }

  // ==================== PLATFORMER SIMULATION (L1, L3, L5, L6) ====================
  function stepPlatformer(s, in1, in2, dt) {
    const inputs = [in1, in2];
    s.players[0]._in = in1;
    s.players[1]._in = in2;

    // Wind gusts (L1 light, L5 heavy storm)
    if (s.level === 1 || s.level === 5) {
      s.windTimer -= dt;
      if (s.windTimer <= 0) {
        s.windTimer = s.level === 5 ? 2.4 + Math.random() * 1.6 : 3.2 + Math.random() * 2.0;
        const maxW = s.level === 5 ? 165 : 58;
        s.windTarget = (Math.random() < 0.5 ? -1 : 1) * (maxW * (0.45 + Math.random() * 0.55));
      }
      s.wind = lerp(s.wind, s.windTarget, dt * 1.4);
    }

    // Update dynamic platforms (crumbling, moving cranes, tilting seesaws)
    for (const pl of s.platforms) {
      pl.dx = 0; pl.dy = 0;
      if (pl.kind === 'crumble') {
        if (pl.state === 'shaking') {
          pl.timer += dt;
          if (pl.timer > 0.65) {
            pl.state = 'falling';
            pl.timer = 0;
            SFX.play('crumble');
            emitEvent({ type: 'sfx', name: 'crumble' });
          }
        } else if (pl.state === 'falling') {
          pl.timer += dt;
          pl.y += 280 * dt;
          if (pl.timer > (pl.regen || 3.4)) {
            pl.state = 'solid';
            pl.timer = 0;
            pl.y = pl.origY;
          }
        }
      } else if (pl.kind === 'crane') {
        const ox = pl.x; const oy = pl.y;
        const t = worldTime * pl.speed + pl.phase;
        pl.x = pl.origX + Math.sin(t) * pl.ampX;
        pl.y = pl.origY + Math.sin(t) * pl.ampY;
        pl.dx = pl.x - ox;
        pl.dy = pl.y - oy;
      } else if (pl.kind === 'seesaw') {
        let torque = 0;
        for (const p of s.players) {
          if (p.onPlatform === pl && !p.ko) {
            const rel = clamp((p.x + p.w / 2 - pl.cx) / (pl.w / 2), -1, 1);
            torque += rel * 2.5;
          }
        }
        // Restoring spring toward flat
        torque -= pl.angle * 1.9;
        pl.angVel += torque * dt;
        pl.angVel *= Math.pow(0.25, dt);
        pl.angle = clamp(pl.angle + pl.angVel * dt, -0.38, 0.38);
      }
    }

    // Move players
    const MOVE_ACC = 1950;
    const MAX_SPD = 248;
    const JUMP_VEL = -470;

    for (let i = 0; i < 2; i++) {
      const p = s.players[i];
      const inp = inputs[i];
      const other = s.players[i === 0 ? 1 : 0];
      p.onPlatform = null;

      if (p.ko) {
        p.anchored = false;
        p.pulling = false;
        p.vx *= 0.92;
        p.vy += s.gravity * 0.65 * dt;
        p.y += p.vy * dt;
        p.x += p.vx * dt;
        resolvePlatformCollisions(s, p);
        // Safety rescue if KO player fell into pit: keep dangling below alive partner!
        if (p.y > s.killY - 40 && !other.ko) {
          p.y = Math.min(p.y, other.y + ROPE_MAX_LEN - 25);
          p.vy = Math.min(p.vy, 0);
        }
        continue;
      }

      const wasGrounded = p.grounded;
      const moveDir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      if (moveDir !== 0) p.facing = moveDir;

      // Anchor & Pull state
      const wantAction = inp.action;
      if (wantAction && !p.latchedToBoss) {
        if (p.grounded && !p.anchored) {
          SFX.play('anchor');
        }
        p.anchored = p.grounded;
        p.pulling = other.ko || (p.grounded && other.y > p.y + 30) || (p.grounded && dist(p.x, p.y, other.x, other.y) > 95);
      } else {
        p.anchored = false;
        p.pulling = false;
      }

      // Horizontal velocity
      const spdMult = p.anchored ? 0.12 : 1.0;
      if (moveDir !== 0) {
        p.vx += moveDir * MOVE_ACC * spdMult * dt;
      } else {
        const drag = p.grounded ? 14 : 3.2;
        p.vx -= p.vx * Math.min(1, drag * dt);
      }
      if (s.wind && (!p.grounded || Math.abs(s.wind) > 90)) {
        p.vx += s.wind * (p.anchored ? 0.12 : p.grounded ? 0.45 : 1.0) * dt * 2.2;
      }
      p.vx = clamp(p.vx, -MAX_SPD * (p.anchored ? 0.35 : 1.15), MAX_SPD * (p.anchored ? 0.35 : 1.15));

      // Coyote jump
      if (p.grounded) p.coyote = 0.1;
      else p.coyote = Math.max(0, p.coyote - dt);

      if (inp.jumpPressed && p.coyote > 0) {
        p.vy = JUMP_VEL;
        p.grounded = false;
        p.coyote = 0;
        p.anchored = false;
        p.latchedToBoss = false;
        SFX.play('jump');
        emitEvent({ type: 'sfx', name: 'jump' });
        spawnParticles(p.x + p.w / 2, p.y + p.h, '#ffffff', 6, 85, 80);
      }

      // Gravity
      p.vy += s.gravity * dt;
      p.vy = Math.min(p.vy, 720);

      // Integrate
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.x = clamp(p.x, 4, s.worldW - p.w - 4);

      resolvePlatformCollisions(s, p);

      if (!wasGrounded && p.grounded && p.vy >= 0) {
        SFX.play('land');
      }
      if (Math.abs(p.vx) > 20 && p.grounded) p.anim += dt * 11;

      // Pit fall -> KO (not instant game over if partner is alive!)
      if (p.y > s.killY) {
        const rescueX = clamp(other.x + (i === 0 ? -36 : 36), 16, s.worldW - 44);
        const rescueY = clamp(other.y - 10, 40, s.killY - 120);
        triggerHurtPlayer(s, p, rescueX, rescueY);
      }
    }

    // Apply Verlet rope physics
    updateRope(s, dt);

    // Checkpoints
    if (s.checkpoints) {
      for (let i = 0; i < s.checkpoints.length; i++) {
        const cp = s.checkpoints[i];
        if (cp.active || cp.phaseBased) continue;
        for (const p of s.players) {
          if (!p.ko && dist(p.x + p.w / 2, p.y + p.h / 2, cp.x, cp.y - 26) < 46) {
            cp.active = true;
            s.checkpointIdx = i;
            s.spawn = { x: cp.x - 16, y: cp.y - 46 };
            SFX.play('checkpoint');
            emitEvent({ type: 'checkpoint' });
            spawnParticles(cp.x, cp.y - 40, '#facc15', 16, 180);
            showToast('Checkpoint saved!');
          }
        }
      }
    }

    // Twin levers (L1)
    if (s.levers && s.levers.length && !s.gateOpen) {
      for (const lv of s.levers) {
        if (lv.pulled) {
          lv.timer -= dt;
          if (lv.timer <= 0) lv.pulled = false;
        }
        for (const p of s.players) {
          if (!p.ko && dist(p.x + p.w / 2, p.y + p.h / 2, lv.x, lv.y - 20) < 38) {
            if (!lv.pulled) {
              SFX.play('lever');
              emitEvent({ type: 'sfx', name: 'lever' });
            }
            lv.pulled = true;
            lv.timer = 1.6;
          }
        }
      }
      if (s.levers.every((l) => l.pulled)) {
        s.gateOpen = true;
        SFX.play('gate');
        emitEvent({ type: 'sfx', name: 'gate' });
        showToast('Summit gate unlocked!');
        spawnParticles(s.gate.x + 14, s.gate.y + 60, '#facc15', 22, 220);
      }
    }

    if (s.gate && s.gateOpen) {
      s.gate.openProg = Math.min(1, s.gate.openProg + dt * 1.6);
    }

    // Spikes
    if (s.spikes) {
      for (const sp of s.spikes) {
        for (const p of s.players) {
          if (!p.ko && rectOverlap(p.x + 3, p.y + 3, p.w - 6, p.h - 4, sp.x + 3, sp.y + 3, sp.w - 6, sp.h - 3)) {
            triggerHurtPlayer(s, p);
          }
        }
      }
    }

    // Patrolling drones (L3)
    if (s.enemies) {
      for (const en of s.enemies) {
        if (!en.alive) continue;
        en.x = en.baseX + Math.sin(worldTime * en.speed) * en.amp;
        for (const p of s.players) {
          if (!p.ko && dist(p.x + p.w / 2, p.y + p.h / 2, en.x, en.y) < en.r + 16) {
            triggerHurtPlayer(s, p);
          }
        }
      }
    }

    // Falling debris (L3)
    if (s.level === 3) {
      s.debrisTimer -= dt;
      if (s.debrisTimer <= 0) {
        s.debrisTimer = 2.0 + Math.random() * 1.4;
        const avgY = (s.players[0].y + s.players[1].y) / 2;
        const avgX = (s.players[0].x + s.players[1].x) / 2;
        s.debris.push({
          x: clamp(avgX + (Math.random() - 0.5) * 340, 120, VW - 120),
          y: avgY - 340,
          vy: 0,
          warn: 0.9,
          r: 14
        });
      }
      for (let i = s.debris.length - 1; i >= 0; i--) {
        const db = s.debris[i];
        if (db.warn > 0) {
          db.warn -= dt;
          continue;
        }
        db.vy += 640 * dt;
        db.y += db.vy * dt;
        for (const p of s.players) {
          if (!p.ko && dist(p.x + p.w / 2, p.y + p.h / 2, db.x, db.y) < db.r + 14) {
            triggerHurtPlayer(s, p);
          }
        }
        if (db.y > s.worldH) s.debris.splice(i, 1);
      }
    }

    // Lightning strikes (L5)
    if (s.stormMode) {
      s.lightningTimer -= dt;
      if (s.lightningTimer <= 0) {
        s.lightningTimer = 2.5 + Math.random() * 1.6;
        const avgX = (s.players[0].x + s.players[1].x) / 2;
        const lx = clamp(avgX + (Math.random() - 0.5) * 360, 120, s.worldW - 120);
        s.lightning.push({ x: lx, warn: 1.35, strike: 0.24 });
        SFX.play('lightningWarn');
        emitEvent({ type: 'sfx', name: 'lightningWarn' });
      }
      for (let i = s.lightning.length - 1; i >= 0; i--) {
        const lt = s.lightning[i];
        if (lt.warn > 0) {
          lt.warn -= dt;
          if (lt.warn <= 0) {
            SFX.play('lightning');
            emitEvent({ type: 'sfx', name: 'lightning' });
            cam.shake = Math.max(cam.shake, 9);
            emitEvent({ type: 'shake', amt: 9 });
          }
        } else {
          lt.strike -= dt;
          for (const p of s.players) {
            if (!p.ko && Math.abs(p.x + p.w / 2 - lt.x) < 26) {
              triggerHurtPlayer(s, p);
            }
          }
          if (lt.strike <= 0) s.lightning.splice(i, 1);
        }
      }
    }

    // Boss arena update (L6)
    if (s.mode === 'boss') {
      stepBoss(s, in1, in2, dt);
    }

    // Goal check (L1, L3, L5)
    if (s.goal && !s.completed) {
      const gx = s.goal.x;
      const gy = s.goal.y - 36;
      const p0In = dist(s.players[0].x + 14, s.players[0].y + 18, gx, gy) < 58;
      const p1In = dist(s.players[1].x + 14, s.players[1].y + 18, gx, gy) < 58;
      if ((p0In || p1In) && dist(s.players[0].x, s.players[0].y, s.players[1].x, s.players[1].y) < 210) {
        completeLevel(s);
      }
    }

    // Camera follow
    if (s.mode === 'platform') {
      const mx = (s.players[0].x + s.players[1].x) / 2 + 14;
      const my = (s.players[0].y + s.players[1].y) / 2 + 18;
      const tx = clamp(mx - VW / 2, 0, Math.max(0, s.worldW - VW));
      const ty = clamp(my - VH / 2, 0, Math.max(0, s.worldH - VH));
      cam.x = lerp(cam.x, tx, Math.min(1, dt * 6));
      cam.y = lerp(cam.y, ty, Math.min(1, dt * 6));
    }

    updateReviveSystem(s, dt);
  }

  function resolvePlatformCollisions(s, p) {
    p.grounded = false;
    const solids = s.platforms;
    for (const pl of solids) {
      if (pl.kind === 'crumble' && pl.state === 'falling' && pl.timer > 0.3) continue;

      if (pl.kind === 'seesaw') {
        const px = p.x + p.w / 2;
        if (px < pl.cx - pl.w / 2 || px > pl.cx + pl.w / 2) continue;
        const surfY = pl.cy + (px - pl.cx) * Math.tan(pl.angle) - 8;
        if (p.vy >= 0 && p.y + p.h >= surfY && p.y + p.h <= surfY + 26) {
          p.y = surfY - p.h;
          p.vy = 0;
          p.grounded = true;
          p.onPlatform = pl;
        }
        continue;
      }

      if (!rectOverlap(p.x, p.y, p.w, p.h, pl.x, pl.y, pl.w, pl.h)) continue;

      const overlapLeft = p.x + p.w - pl.x;
      const overlapRight = pl.x + pl.w - p.x;
      const overlapTop = p.y + p.h - pl.y;
      const overlapBottom = pl.y + pl.h - p.y;
      const minOv = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);

      if (minOv === overlapTop && p.vy >= 0) {
        p.y = pl.y - p.h;
        p.vy = 0;
        p.grounded = true;
        p.onPlatform = pl;
        if (pl.dx) p.x += pl.dx;
        if (pl.dy) p.y += pl.dy;
        if (pl.kind === 'crumble' && pl.state === 'solid') {
          pl.state = 'shaking';
          pl.timer = 0;
        }
      } else if (minOv === overlapBottom && p.vy < 0 && (pl.kind === 'rock' || pl.kind === 'ruin')) {
        p.y = pl.y + pl.h;
        p.vy = 0;
      } else if (minOv === overlapLeft) {
        p.x = pl.x - p.w;
        p.vx = 0;
      } else if (minOv === overlapRight) {
        p.x = pl.x + pl.w;
        p.vx = 0;
      }
    }

    // Closed summit gate acts as wall in L1
    if (s.gate && s.gate.openProg < 0.85) {
      const g = s.gate;
      const gy = g.y - g.openProg * 120;
      if (rectOverlap(p.x, p.y, p.w, p.h, g.x, gy, g.w, g.h)) {
        if (p.x < g.x) {
          p.x = g.x - p.w;
          p.vx = Math.min(0, p.vx);
        } else {
          p.x = g.x + g.w;
          p.vx = Math.max(0, p.vx);
        }
      }
    }
  }

  // ---------- LEVEL 2: RIVER CROSSING ----------
  function stepRiver(s, in1, in2, dt) {
    const boat = s.boat;
    const rowIn = swapRolesFlag ? in2 : in1;
    const steerIn = swapRolesFlag ? in1 : in2;

    s.players[0]._in = in1;
    s.players[1]._in = in2;

    if (boat.hitCd > 0) boat.hitCd -= dt;
    if (boat.oarCooldown > 0) boat.oarCooldown -= dt;
    if (boat.oarPulse > 0) boat.oarPulse -= dt;

    // Propulsion (oar push)
    if (rowIn.actionPressed && boat.oarCooldown <= 0) {
      boat.speed = Math.min(280, boat.speed + 78);
      boat.oarCooldown = 0.24;
      boat.oarPulse = 0.22;
      SFX.play('row');
      emitEvent({ type: 'sfx', name: 'row' });
      spawnParticles(boat.x - 32, 415, '#e0f2fe', 6, 90, 0);
    }
    boat.speed = lerp(boat.speed, 102, dt * 1.15);
    boat.y += boat.speed * dt;

    // Steering
    const steerDir = (steerIn.right ? 1 : 0) - (steerIn.left ? 1 : 0);
    boat.vx = lerp(boat.vx, steerDir * 245, dt * 7);
    boat.angle = lerp(boat.angle, steerDir * 0.22, dt * 8);

    // Whirlpool pull
    for (const wp of s.whirlpools) {
      const sy = wp.y + boat.y + 410;
      const d = dist(boat.x, 405, wp.x, sy);
      if (d < wp.r + 36) {
        const pull = (1 - d / (wp.r + 36)) * 180;
        boat.vx += Math.sign(wp.x - boat.x) * pull * dt * 4;
        boat.speed = Math.max(55, boat.speed - pull * dt * 1.2);
      }
    }

    boat.x = clamp(boat.x + boat.vx * dt, s.riverLeft + 38, s.riverRight - 38);

    // Seat players inside boat
    s.players[0].x = boat.x - 24;
    s.players[0].y = 382;
    s.players[1].x = boat.x + 2;
    s.players[1].y = 398;

    // Both roles can fire cannon! Steer player via Action/Fire, Oar player via Jump/Up/Fire
    for (let i = 0; i < 2; i++) {
      const p = s.players[i];
      if (p.fireCd > 0) p.fireCd -= dt;
      const isOar = (swapRolesFlag ? 1 : 0) === i;
      const inp = i === 0 ? in1 : in2;
      const wantsShoot = isOar ? (inp.jump || inp.fire || inp.up) : (inp.action || inp.fire);
      if (!p.ko && wantsShoot && p.fireCd <= 0) {
        p.fireCd = 0.26;
        const ax = inp.aimX - boat.x;
        const ay = Math.min(-40, inp.aimY - 395);
        const len = Math.hypot(ax, ay) || 1;
        s.projectiles.push({
          x: boat.x,
          y: 375,
          vx: (ax / len) * 520,
          vy: (ay / len) * 520,
          color: p.color,
          life: 1.0
        });
        SFX.play('shoot');
        emitEvent({ type: 'sfx', name: 'shoot' });
      }
    }

    // Projectiles vs enemies
    for (let i = s.projectiles.length - 1; i >= 0; i--) {
      const pr = s.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.life -= dt;
      let hit = false;
      for (const en of s.enemies) {
        if (!en.alive) continue;
        const ey = en.y + boat.y + 410;
        if (dist(pr.x, pr.y, en.x, ey) < en.r + 12) {
          en.hp--;
          hit = true;
          SFX.play('hit');
          emitEvent({ type: 'sfx', name: 'hit' });
          spawnParticles(en.x, ey, '#facc15', 10, 160, 0);
          if (en.hp <= 0) {
            en.alive = false;
            spawnParticles(en.x, ey, '#ef4444', 16, 200, 0);
          }
          break;
        }
      }
      if (hit || pr.life <= 0) s.projectiles.splice(i, 1);
    }

    // Enemies patrol & collide with boat
    for (const en of s.enemies) {
      if (!en.alive) continue;
      if (en.kind === 'croc') {
        en.x = en.baseX + Math.sin(worldTime * en.speed) * en.amp;
      }
      const ey = en.y + boat.y + 410;
      if (boat.hitCd <= 0 && dist(boat.x, 405, en.x, ey) < en.r + 32) {
        boat.hitCd = 1.1;
        boat.speed = Math.max(55, boat.speed * 0.55);
        en.alive = false;
        const target = !s.players[0].ko ? s.players[0] : s.players[1];
        triggerHurtPlayer(s, target);
      }
    }

    // Rocks collide with boat
    for (const rk of s.rocks) {
      const ry = rk.y + boat.y + 410;
      if (boat.hitCd <= 0 && dist(boat.x, 405, rk.x, ry) < rk.r + 28) {
        boat.hitCd = 1.1;
        boat.speed = Math.max(50, boat.speed * 0.5);
        boat.vx = Math.sign(boat.x - rk.x) * 200;
        const target = !s.players[1].ko ? s.players[1] : s.players[0];
        triggerHurtPlayer(s, target);
      }
    }

    // Checkpoints
    for (let i = 0; i < s.checkpoints.length; i++) {
      const cp = s.checkpoints[i];
      if (!cp.active && boat.y >= cp.dist) {
        cp.active = true;
        s.checkpointIdx = i;
        s.checkpointDist = cp.dist;
        SFX.play('checkpoint');
        emitEvent({ type: 'checkpoint' });
        showToast('River buoy checkpoint!');
      }
    }

    updateRope(s, dt);
    updateReviveSystem(s, dt);

    if (boat.y >= s.goalDist && !s.completed) {
      completeLevel(s);
    }
  }

  // ---------- LEVEL 4: SUNKEN MINECART ----------
  function stepMinecart(s, in1, in2, dt) {
    const cart = s.cart;
    const driveIn = swapRolesFlag ? in2 : in1;
    const gunIn = swapRolesFlag ? in1 : in2;

    s.players[0]._in = in1;
    s.players[1]._in = in2;

    if (cart.hitCd > 0) cart.hitCd -= dt;
    if (cart.switchCd > 0) cart.switchCd -= dt;

    // Speed control (brake / boost)
    cart.boost = driveIn.right;
    cart.brake = driveIn.left;
    const targetSpd = cart.boost ? 370 : cart.brake ? 130 : 255;
    cart.speed = lerp(cart.speed, targetSpd, dt * 5);
    cart.x += cart.speed * dt;

    // Track switch
    if (cart.switchCd <= 0) {
      if (driveIn.up && cart.lane === 1) {
        cart.lane = 0; cart.switchCd = 0.22;
        SFX.play('switch'); emitEvent({ type: 'sfx', name: 'switch' });
      } else if ((driveIn.down || (driveIn.jumpPressed && !driveIn.up)) && cart.lane === 0) {
        cart.lane = 1; cart.switchCd = 0.22;
        SFX.play('switch'); emitEvent({ type: 'sfx', name: 'switch' });
      } else if (driveIn.jumpPressed && cart.lane === 1) {
        cart.lane = 0; cart.switchCd = 0.22;
        SFX.play('switch'); emitEvent({ type: 'sfx', name: 'switch' });
      }
    }

    cart.visualY = lerp(cart.visualY, s.laneY[cart.lane], Math.min(1, dt * 13));

    const cartScreenX = 205;
    s.players[0].x = cartScreenX - 24;
    s.players[0].y = cart.visualY - 58;
    s.players[1].x = cartScreenX + 2;
    s.players[1].y = cart.visualY - 58;

    // Lantern aim angle
    const dxAim = Math.max(40, gunIn.aimX - cartScreenX);
    const dyAim = gunIn.aimY - (cart.visualY - 40);
    s.lanternAngle = clamp(Math.atan2(dyAim, dxAim), -0.68, 0.58);

    // Blaster fire
    const gunner = swapRolesFlag ? s.players[0] : s.players[1];
    if (gunner.fireCd > 0) gunner.fireCd -= dt;
    if (!gunner.ko && (gunIn.action || gunIn.fire) && gunner.fireCd <= 0) {
      gunner.fireCd = 0.22;
      s.projectiles.push({
        x: cartScreenX + 20,
        y: cart.visualY - 40,
        vx: Math.cos(s.lanternAngle) * 680,
        vy: Math.sin(s.lanternAngle) * 680,
        life: 1.0,
        color: '#facc15'
      });
      SFX.play('shoot');
      emitEvent({ type: 'sfx', name: 'shoot' });
    }

    // Projectiles vs bats/stalactites
    for (let i = s.projectiles.length - 1; i >= 0; i--) {
      const pr = s.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.life -= dt;
      let hit = false;
      for (const h of s.hazards) {
        if (!h.alive || h.kind === 'gap') continue;
        const hx = h.x - cart.x + cartScreenX;
        const hy = s.laneY[h.lane] - 32;
        if (dist(pr.x, pr.y, hx, hy) < h.r + 14) {
          h.alive = false;
          hit = true;
          SFX.play('hit'); emitEvent({ type: 'sfx', name: 'hit' });
          spawnParticles(hx, hy, '#facc15', 14, 190, 80);
          break;
        }
      }
      if (hit || pr.life <= 0) s.projectiles.splice(i, 1);
    }

    // Hazards vs cart
    for (const h of s.hazards) {
      if (!h.alive) continue;
      if (h.lane !== cart.lane) continue;
      const hx = h.x - cart.x + cartScreenX;
      if (h.kind === 'gap') {
        if (cart.hitCd <= 0 && hx < cartScreenX + 28 && hx + h.w > cartScreenX - 28) {
          cart.hitCd = 1.2;
          const victim = !s.players[0].ko ? s.players[0] : s.players[1];
          triggerHurtPlayer(s, victim);
        }
      } else {
        if (cart.hitCd <= 0 && Math.abs(hx - cartScreenX) < h.r + 28) {
          h.alive = false;
          cart.hitCd = 1.2;
          const victim = !s.players[1].ko ? s.players[1] : s.players[0];
          triggerHurtPlayer(s, victim);
        }
      }
    }

    // Checkpoints
    for (let i = 0; i < s.checkpoints.length; i++) {
      const cp = s.checkpoints[i];
      if (!cp.active && cart.x >= cp.dist) {
        cp.active = true;
        s.checkpointIdx = i;
        s.checkpointDist = cp.dist;
        SFX.play('checkpoint');
        emitEvent({ type: 'checkpoint' });
        showToast('Mine lantern checkpoint!');
      }
    }

    updateRope(s, dt);
    updateReviveSystem(s, dt);

    if (cart.x >= s.goalDist && !s.completed) {
      completeLevel(s);
    }
  }

  // ---------- LEVEL 6: FINAL BOSS ----------
  function stepBoss(s, in1, in2, dt) {
    const b = s.boss;
    if (b.state === 'dead') return;
    if (b.hitFlash > 0) b.hitFlash -= dt;

    if (b.state === 'dying') {
      b.stateTimer -= dt;
      if (Math.random() < 0.35) {
        spawnParticles(b.x + (Math.random() - 0.5) * 90, b.y + (Math.random() - 0.5) * 70, '#facc15', 6, 210);
      }
      if (b.stateTimer <= 0) {
        b.state = 'dead';
        SFX.play('explosion');
        emitEvent({ type: 'sfx', name: 'explosion' });
        spawnParticles(b.x, b.y, '#ef4444', 36, 300);
        completeLevel(s);
      }
      return;
    }

    const spd = 1.0 + (b.phase - 1) * 0.38;
    b.x = VW / 2 + Math.sin(worldTime * 0.9 * spd) * (b.state === 'exposed' ? 75 : 220);
    b.y = 128 + Math.sin(worldTime * 1.9) * 18 + (b.state === 'latchReady' ? 28 : 0);
    b.latchX = b.x;
    b.latchY = b.y + 82;

    // Check if any player latches onto the boss ring with Action
    let someoneLatched = false;
    for (const p of s.players) {
      const inp = p._in;
      if (!p.ko && b.state === 'latchReady' && inp && inp.action) {
        const d = dist(p.x + p.w / 2, p.y + p.h / 2, b.latchX, b.latchY);
        if (d < 85 || p.latchedToBoss) {
          p.latchedToBoss = true;
          someoneLatched = true;
          // Pull down/away opens the armor plate!
          b.latchPull = Math.min(1, b.latchPull + dt * 0.95);
          // Slight tug tether keeping player hanging near boss ring
          if (d > 70) {
            const nx = (b.latchX - (p.x + p.w / 2)) / d;
            const ny = (b.latchY - (p.y + p.h / 2)) / d;
            p.vx += nx * 520 * dt;
            p.vy += ny * 520 * dt;
          }
        }
      } else {
        p.latchedToBoss = false;
      }
    }

    if (b.state === 'patrol') {
      b.stateTimer -= dt;
      if (b.stateTimer <= 0) {
        b.state = 'latchReady';
        b.latchPull = 0;
        b.stateTimer = 7.0;
        showToast('Latch the Boss Ring with Action!');
      }
    } else if (b.state === 'latchReady') {
      b.stateTimer -= dt;
      if (!someoneLatched) b.latchPull = Math.max(0, b.latchPull - dt * 0.35);
      if (b.latchPull >= 1) {
        b.state = 'exposed';
        b.stateTimer = 5.5;
        for (const p of s.players) p.latchedToBoss = false;
        SFX.play('gate');
        emitEvent({ type: 'sfx', name: 'gate' });
        showToast('CORE EXPOSED! Fire now!');
      } else if (b.stateTimer <= 0) {
        b.state = 'patrol';
        b.stateTimer = 2.0;
      }
    } else if (b.state === 'exposed') {
      b.stateTimer -= dt;
      if (b.stateTimer <= 0) {
        b.state = 'patrol';
        b.stateTimer = 2.2;
      }
    }

    // Player plasma shots (aimed at mouse/boss during exposed phase)
    for (let i = 0; i < 2; i++) {
      const p = s.players[i];
      const inp = i === 0 ? in1 : in2;
      if (p.fireCd > 0) p.fireCd -= dt;
      const canShoot = !p.ko && !p.latchedToBoss && (inp.fire || (b.state === 'exposed' && inp.action));
      if (canShoot && p.fireCd <= 0) {
        p.fireCd = 0.23;
        const ox = p.x + p.w / 2;
        const oy = p.y + 10;
        const tx = b.state === 'exposed' ? b.x : inp.aimX;
        const ty = b.state === 'exposed' ? b.y : inp.aimY;
        const dx = tx - ox;
        const dy = ty - oy;
        const len = Math.hypot(dx, dy) || 1;
        s.projectiles.push({
          x: ox, y: oy,
          vx: (dx / len) * 620,
          vy: (dy / len) * 620,
          color: p.color,
          life: 1.2
        });
        SFX.play('shoot');
        emitEvent({ type: 'sfx', name: 'shoot' });
      }
    }

    // Boss attacks
    b.attackCd -= dt;
    if (b.attackCd <= 0 && b.state !== 'exposed') {
      b.attackCd = Math.max(1.05, 2.35 - b.phase * 0.35);
      const target = s.players[Math.random() < 0.5 ? 0 : 1];
      const dx = (target.x + target.w / 2) - b.x;
      const dy = (target.y + target.h / 2) - b.y;
      const len = Math.hypot(dx, dy) || 1;
      const shotCount = b.phase === 3 ? 3 : b.phase === 2 ? 2 : 1;
      for (let k = 0; k < shotCount; k++) {
        const spread = (k - (shotCount - 1) / 2) * 0.22;
        const ang = Math.atan2(dy, dx) + spread;
        s.bossShots.push({
          x: b.x, y: b.y + 38,
          vx: Math.cos(ang) * (240 + b.phase * 35),
          vy: Math.sin(ang) * (240 + b.phase * 35),
          r: 10,
          life: 3.5
        });
      }
      SFX.play('hit');
    }

    // Player projectiles vs boss core
    for (let i = s.projectiles.length - 1; i >= 0; i--) {
      const pr = s.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.life -= dt;
      if (dist(pr.x, pr.y, b.x, b.y) < b.r) {
        if (b.state === 'exposed') {
          b.hp = Math.max(0, b.hp - 11);
          b.hitFlash = 0.14;
          cam.shake = Math.max(cam.shake, 5);
          SFX.play('hit');
          emitEvent({ type: 'sfx', name: 'hit' });
          spawnParticles(pr.x, pr.y, '#38bdf8', 10, 180);
          if (b.hp <= 66 && b.phase === 1) {
            b.phase = 2;
            s.checkpoints[0].active = true;
            SFX.play('checkpoint');
            emitEvent({ type: 'checkpoint' });
            showToast('Boss Phase 2! Checkpoint saved!');
          } else if (b.hp <= 33 && b.phase === 2) {
            b.phase = 3;
            SFX.play('checkpoint');
            showToast('Boss Phase 3 — Final Push!');
          }
          if (b.hp <= 0) {
            b.state = 'dying';
            b.stateTimer = 1.6;
            s.bossShots = [];
            SFX.play('explosion');
            emitEvent({ type: 'sfx', name: 'explosion' });
          }
        } else {
          // Armor deflection spark
          spawnParticles(pr.x, pr.y, '#cbd5e1', 4, 90);
        }
        s.projectiles.splice(i, 1);
        continue;
      }
      if (pr.life <= 0) s.projectiles.splice(i, 1);
    }

    // Boss shots vs players
    for (let i = s.bossShots.length - 1; i >= 0; i--) {
      const sh = s.bossShots[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.life -= dt;
      for (const p of s.players) {
        if (!p.ko && dist(p.x + p.w / 2, p.y + p.h / 2, sh.x, sh.y) < sh.r + 14) {
          triggerHurtPlayer(s, p);
          sh.life = 0;
        }
      }
      if (sh.life <= 0 || sh.x < -30 || sh.x > VW + 30 || sh.y > VH + 30) {
        s.bossShots.splice(i, 1);
      }
    }
  }

  function completeLevel(s) {
    if (s.completed) return;
    s.completed = true;
    emitEvent({ type: 'levelComplete', level: s.level });
    handleLevelCompleteUI(s.level);
  }

  // ==================== COMPACT STATE SNAPSHOT & INTERPOLATION ====================
  function buildSnapshot(s) {
    const snap = {
      l: s.level,
      m: s.mode,
      sw: swapRolesFlag ? 1 : 0,
      w: r0(s.wind || 0),
      p: s.players.map((p) => [
        r1(p.x), r1(p.y), r1(p.vx), r1(p.vy),
        (p.ko ? 1 : 0) | (p.anchored ? 2 : 0) | (p.pulling ? 4 : 0) | (p.latchedToBoss ? 8 : 0) | (p.facing < 0 ? 16 : 0),
        r1(p.reviveTimer),
        p.invuln > 0 ? 1 : 0
      ]),
      rt: r1(s.rope.tension),
      rn: s.rope.nodes.map((n) => [r0(n.x), r0(n.y)]),
      cx: r0(cam.x),
      cy: r0(cam.y)
    };
    if (s.checkpoints) snap.cp = s.checkpoints.map((c) => (c.active ? 1 : 0));
    if (s.levers) snap.lv = s.levers.map((l) => (l.pulled ? 1 : 0));
    if (s.gate) snap.go = r1(s.gate.openProg);
    if (s.mode === 'platform') {
      snap.pl = s.platforms
        .map((pl, idx) => (pl.kind === 'crumble' || pl.kind === 'crane' || pl.kind === 'seesaw'
          ? [idx, r0(pl.x), r0(pl.y), pl.state === 'shaking' ? 1 : pl.state === 'falling' ? 2 : 0, Math.round((pl.angle || 0) * 100) / 100]
          : null))
        .filter(Boolean);
      if (s.enemies) snap.en = s.enemies.map((e) => [r0(e.x), r0(e.y), e.alive ? 1 : 0]);
      if (s.debris && s.debris.length) snap.db = s.debris.map((d) => [r0(d.x), r0(d.y), r1(d.warn)]);
      if (s.lightning && s.lightning.length) snap.lt = s.lightning.map((l) => [r0(l.x), r1(l.warn), r1(l.strike)]);
    } else if (s.mode === 'river') {
      snap.b = [r1(s.boat.x), r1(s.boat.y), r0(s.boat.speed), r1(s.boat.oarPulse), Math.round(s.boat.angle * 100) / 100];
      snap.en = s.enemies.map((e) => [r0(e.x), e.alive ? 1 : 0]);
      snap.pr = s.projectiles.map((pr) => [r0(pr.x), r0(pr.y), pr.color]);
    } else if (s.mode === 'minecart') {
      snap.c = [r1(s.cart.x), s.cart.lane, r1(s.cart.visualY), Math.round(s.lanternAngle * 100) / 100];
      snap.hz = s.hazards.map((h) => (h.alive ? 1 : 0));
      snap.pr = s.projectiles.map((pr) => [r0(pr.x), r0(pr.y)]);
    } else if (s.mode === 'boss') {
      const b = s.boss;
      snap.bs = [r1(b.x), r1(b.y), r0(b.hp), b.phase, b.state, r1(b.latchPull), r1(b.hitFlash), r1(b.latchX), r1(b.latchY)];
      snap.pr = s.projectiles.map((pr) => [r0(pr.x), r0(pr.y), pr.color]);
      snap.bsh = s.bossShots.map((sh) => [r0(sh.x), r0(sh.y)]);
      snap.pl = s.platforms
        .map((pl, idx) => (pl.kind === 'crumble'
          ? [idx, r0(pl.x), r0(pl.y), pl.state === 'shaking' ? 1 : pl.state === 'falling' ? 2 : 0, 0]
          : null))
        .filter(Boolean);
    }
    return snap;
  }

  function applyInterpolatedSnapshot(s, dt) {
    const tgt = net.remoteStateTarget;
    if (!tgt || !s) return;
    if (tgt.l !== s.level) return;

    const k = Math.min(1, dt * 15);
    const prevSw = swapRolesFlag;
    swapRolesFlag = Boolean(tgt.sw);
    if (prevSw !== swapRolesFlag) updateHudRoleHint();
    s.wind = lerp(s.wind || 0, tgt.w || 0, k);
    cam.x = lerp(cam.x, tgt.cx || 0, k);
    cam.y = lerp(cam.y, tgt.cy || 0, k);

    for (let i = 0; i < 2; i++) {
      const tp = tgt.p[i];
      if (!tp) continue;
      const p = s.players[i];
      p.x = lerp(p.x, tp[0], k);
      p.y = lerp(p.y, tp[1], k);
      p.vx = tp[2]; p.vy = tp[3];
      const fl = tp[4];
      p.ko = Boolean(fl & 1);
      p.anchored = Boolean(fl & 2);
      p.pulling = Boolean(fl & 4);
      p.latchedToBoss = Boolean(fl & 8);
      p.facing = (fl & 16) ? -1 : 1;
      p.reviveTimer = tp[5];
      p.invuln = tp[6] ? 0.5 : 0;
      if (Math.abs(p.vx) > 20) p.anim += dt * 10;
    }

    s.rope.tension = lerp(s.rope.tension, tgt.rt || 0, k);
    if (tgt.rn && tgt.rn.length === s.rope.nodes.length) {
      for (let i = 0; i < tgt.rn.length; i++) {
        s.rope.nodes[i].x = lerp(s.rope.nodes[i].x, tgt.rn[i][0], k);
        s.rope.nodes[i].y = lerp(s.rope.nodes[i].y, tgt.rn[i][1], k);
      }
    }

    if (tgt.cp && s.checkpoints) {
      for (let i = 0; i < tgt.cp.length && i < s.checkpoints.length; i++) {
        s.checkpoints[i].active = Boolean(tgt.cp[i]);
      }
    }
    if (tgt.lv && s.levers) {
      for (let i = 0; i < tgt.lv.length && i < s.levers.length; i++) {
        s.levers[i].pulled = Boolean(tgt.lv[i]);
      }
    }
    if (s.gate && typeof tgt.go === 'number') s.gate.openProg = tgt.go;

    if (tgt.pl && s.platforms) {
      for (const arr of tgt.pl) {
        const pl = s.platforms[arr[0]];
        if (!pl) continue;
        pl.x = lerp(pl.x, arr[1], k);
        pl.y = lerp(pl.y, arr[2], k);
        pl.state = arr[3] === 1 ? 'shaking' : arr[3] === 2 ? 'falling' : 'solid';
        pl.angle = lerp(pl.angle || 0, arr[4] || 0, k);
      }
    }

    if (s.mode === 'platform') {
      if (tgt.en && s.enemies) {
        for (let i = 0; i < tgt.en.length && i < s.enemies.length; i++) {
          s.enemies[i].x = lerp(s.enemies[i].x, tgt.en[i][0], k);
          s.enemies[i].y = lerp(s.enemies[i].y, tgt.en[i][1], k);
          s.enemies[i].alive = Boolean(tgt.en[i][2]);
        }
      }
      s.debris = tgt.db ? tgt.db.map((d) => ({ x: d[0], y: d[1], warn: d[2], r: 14 })) : [];
      s.lightning = tgt.lt ? tgt.lt.map((l) => ({ x: l[0], warn: l[1], strike: l[2] })) : [];
    } else if (s.mode === 'river' && tgt.b) {
      s.boat.x = lerp(s.boat.x, tgt.b[0], k);
      s.boat.y = lerp(s.boat.y, tgt.b[1], k);
      s.boat.speed = tgt.b[2];
      s.boat.oarPulse = tgt.b[3];
      s.boat.angle = tgt.b[4];
      if (tgt.en && s.enemies) {
        for (let i = 0; i < tgt.en.length && i < s.enemies.length; i++) {
          s.enemies[i].x = lerp(s.enemies[i].x, tgt.en[i][0], k);
          s.enemies[i].alive = Boolean(tgt.en[i][1]);
        }
      }
      s.projectiles = (tgt.pr || []).map((p) => ({ x: p[0], y: p[1], color: p[2] }));
    } else if (s.mode === 'minecart' && tgt.c) {
      s.cart.x = lerp(s.cart.x, tgt.c[0], k);
      s.cart.lane = tgt.c[1];
      s.cart.visualY = lerp(s.cart.visualY, tgt.c[2], k);
      s.lanternAngle = lerp(s.lanternAngle, tgt.c[3], k);
      if (tgt.hz && s.hazards) {
        for (let i = 0; i < tgt.hz.length && i < s.hazards.length; i++) {
          s.hazards[i].alive = Boolean(tgt.hz[i]);
        }
      }
      s.projectiles = (tgt.pr || []).map((p) => ({ x: p[0], y: p[1], color: '#facc15' }));
    } else if (s.mode === 'boss' && tgt.bs) {
      const b = s.boss;
      b.x = lerp(b.x, tgt.bs[0], k);
      b.y = lerp(b.y, tgt.bs[1], k);
      b.hp = tgt.bs[2];
      b.phase = tgt.bs[3];
      b.state = tgt.bs[4];
      b.latchPull = tgt.bs[5];
      b.hitFlash = tgt.bs[6];
      b.latchX = lerp(b.latchX, tgt.bs[7], k);
      b.latchY = lerp(b.latchY, tgt.bs[8], k);
      s.projectiles = (tgt.pr || []).map((p) => ({ x: p[0], y: p[1], color: p[2] }));
      s.bossShots = (tgt.bsh || []).map((sh) => ({ x: sh[0], y: sh[1], r: 10 }));
    }
  }

  // ==================== FLAT-VECTOR CARTOON RENDERER ====================
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  function drawRoundedRect(x, y, w, h, r) {
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    const rad = Array.isArray(r) ? r[0] : r;
    const rr = Math.min(rad, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  // Lightweight half-res offscreen lightmap for Level 4 lantern cone (zero winding artifacts)
  const lightCanvas = document.createElement('canvas');
  lightCanvas.width = VW / 2;
  lightCanvas.height = VH / 2;
  const lightCtx = lightCanvas.getContext('2d');

  function render() {
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.save();
    // Letterbox/scale cleanly to fill viewport nicely while keeping VW×VH fair
    const scale = Math.min(cw / VW, ch / VH);
    const ox = (cw - VW * scale) / 2;
    const oy = (ch - VH * scale) / 2;
    ctx.fillStyle = '#182230';
    ctx.fillRect(0, 0, cw, ch);

    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // Clip to virtual viewport
    ctx.beginPath();
    ctx.rect(0, 0, VW, VH);
    ctx.clip();

    if (!state) {
      drawTitleBackground();
      ctx.restore();
      return;
    }

    const sx = cam.shake > 0.2 ? (Math.random() - 0.5) * cam.shake : 0;
    const sy = cam.shake > 0.2 ? (Math.random() - 0.5) * cam.shake : 0;
    ctx.translate(sx, sy);

    if (state.mode === 'river') {
      renderRiver(state);
    } else if (state.mode === 'minecart') {
      renderMinecart(state);
    } else if (state.mode === 'boss') {
      renderBossLevel(state);
    } else {
      renderPlatformLevel(state);
    }

    // Particles (screen or world already applied inside helpers!)
    ctx.restore();
  }

  function drawTitleBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, VH);
    grad.addColorStop(0, '#60a5fa');
    grad.addColorStop(1, '#dbeafe');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VW, VH);

    // Parallax mountain silhouettes
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(0, VH); ctx.lineTo(140, 290); ctx.lineTo(290, VH);
    ctx.lineTo(480, 230); ctx.lineTo(680, VH); ctx.lineTo(840, 260); ctx.lineTo(VW, VH);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(0, VH); ctx.lineTo(220, 360); ctx.lineTo(420, VH);
    ctx.lineTo(660, 340); ctx.lineTo(960, 400); ctx.lineTo(VW, VH);
    ctx.closePath();
    ctx.fill();

    // Decorative clouds
    drawCloud(180 + Math.sin(worldTime * 0.2) * 30, 110, 1.0);
    drawCloud(690 + Math.cos(worldTime * 0.17) * 40, 95, 1.2);
  }

  function drawCloud(x, y, s = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.arc(24, -8, 28, 0, Math.PI * 2);
    ctx.arc(54, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRope(s) {
    const nodes = s.rope.nodes;
    const t = clamp(s.rope.tension, 0, 1);
    let col = '#f8fafc'; // white
    if (t > 0.8) col = '#ef4444'; // red
    else if (t > 0.5) col = '#facc15'; // yellow

    const jitter = t > 0.82 ? (Math.random() - 0.5) * 2.5 : 0;

    // Dark outline
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 9.5;
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y + jitter);
    for (let i = 1; i < nodes.length; i++) {
      ctx.lineTo(nodes[i].x, nodes[i].y + (i % 2 === 0 ? jitter : -jitter));
    }
    ctx.stroke();

    // Inner tension color
    ctx.strokeStyle = col;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }

  function drawCharacter(p, chatBubble, isScreenSpace = false) {
    const cx = p.x + p.w / 2;
    const cy = p.y + p.h / 2;
    const bob = p.grounded && Math.abs(p.vx) > 20 ? Math.sin(p.anim) * 2.5 : 0;

    ctx.save();
    ctx.translate(cx, cy + bob);

    if (p.invuln > 0 && Math.floor(worldTime * 16) % 2 === 0) {
      ctx.globalAlpha = 0.55;
    }

    // Anchor clamp ring under feet
    if (p.anchored && !p.ko) {
      ctx.strokeStyle = p.idx === 0 ? '#60a5fa' : '#fdba74';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(0, p.h / 2, 22, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Little scarf fluttering behind
    ctx.fillStyle = p.scarf;
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-p.facing * 6, 1);
    ctx.quadraticCurveTo(
      -p.facing * 20, -2 + Math.sin(worldTime * 10 + p.idx) * 5,
      -p.facing * 26, 6 + Math.cos(worldTime * 8) * 3
    );
    ctx.lineTo(-p.facing * 12, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Feet
    ctx.fillStyle = p.dark;
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 2.5;
    const stride = p.grounded && Math.abs(p.vx) > 20 ? Math.sin(p.anim) * 5 : 0;
    ctx.beginPath();
    ctx.ellipse(-6 + stride, 15, 5.5, 4, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(6 - stride, 15, 5.5, 4, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();

    // Rounded flat-vector body
    ctx.fillStyle = p.ko ? '#94a3b8' : p.color;
    drawRoundedRect(-14, -17, 28, 30, 11);
    ctx.fill();
    ctx.stroke();

    // Subtle specular highlight
    ctx.fillStyle = p.ko ? '#cbd5e1' : p.light;
    drawRoundedRect(-10, -13, 10, 6, 3);
    ctx.fill();

    // Eyes
    const exOff = p.facing * 3.5;
    if (p.ko) {
      // X X dizzy eyes
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2.4;
      for (const sx of [-5, 5]) {
        ctx.beginPath();
        ctx.moveTo(sx - 3, -7); ctx.lineTo(sx + 3, -1);
        ctx.moveTo(sx + 3, -7); ctx.lineTo(sx - 3, -1);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(-5 + exOff, -4, 4.2, 0, Math.PI * 2);
      ctx.arc(5 + exOff, -4, 4.2, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1d2432';
      ctx.beginPath();
      ctx.arc(-4.2 + exOff * 1.25, -4, 2.0, 0, Math.PI * 2);
      ctx.arc(5.8 + exOff * 1.25, -4, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Small P1 / P2 badge above head
    if (!p.ko) {
      ctx.fillStyle = p.idx === 0 ? '#2f80ed' : '#f27d26';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 1.6;
      drawRoundedRect(-11, -33, 22, 12, 6);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 8.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.idx === 0 ? 'P1' : 'P2', 0, -27);
    }

    // 5-second revive countdown ring & label above KO player
    if (p.ko) {
      const ratio = clamp(p.reviveTimer / REVIVE_TIME, 0, 1);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -44, 17, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();

      ctx.strokeStyle = ratio > 0.35 ? '#f59e0b' : '#ef4444';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(0, -44, 13.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();

      ctx.fillStyle = '#1d2432';
      ctx.font = '900 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.max(0, p.reviveTimer).toFixed(1), 0, -44);
    }

    // Quick Chat Speech Bubble cloud!
    if (chatBubble) {
      const meta = QUICK_CHATS[chatBubble.id];
      const by = p.ko ? -82 : -56;
      const age = chatBubble.max - chatBubble.timer;
      const pop = age < 0.14 ? 0.5 + (age / 0.14) * 0.5 : chatBubble.timer < 0.25 ? chatBubble.timer / 0.25 : 1;
      ctx.save();
      ctx.translate(0, by);
      ctx.scale(pop, pop);
      ctx.fillStyle = meta.color;
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2.5;
      drawRoundedRect(-44, -17, 88, 30, 14);
      ctx.fill(); ctx.stroke();
      // Speech tail
      ctx.beginPath();
      ctx.moveTo(-6, 12); ctx.lineTo(0, 21); ctx.lineTo(7, 12);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Clean label
      ctx.fillStyle = '#1d2432';
      ctx.font = '800 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${meta.icon} ${meta.label}`, 0, -1);
      ctx.restore();
    }

    ctx.restore();
  }

  function renderParticles() {
    for (const pt of particles) {
      const a = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = pt.color;
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * a + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // ---------- RENDER PLATFORMER (L1, L3, L5) ----------
  function renderPlatformLevel(s) {
    // Background sky per level
    const grad = ctx.createLinearGradient(0, 0, 0, VH);
    if (s.level === 1) {
      grad.addColorStop(0, '#56a3f5');
      grad.addColorStop(1, '#dbeafe');
    } else if (s.level === 3) {
      grad.addColorStop(0, '#312e81');
      grad.addColorStop(0.55, '#c2410c');
      grad.addColorStop(1, '#fbbf24');
    } else {
      grad.addColorStop(0, '#1e1b4b');
      grad.addColorStop(0.65, '#4c1d95');
      grad.addColorStop(1, '#64748b');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VW, VH);

    // Parallax silhouettes
    if (s.level === 1) {
      drawCloud(120 - (cam.x * 0.15) % 240, 80, 0.9);
      drawCloud(500 - (cam.x * 0.18) % 300, 115, 1.15);
      drawCloud(820 - (cam.x * 0.12) % 260, 65, 0.8);
      ctx.fillStyle = 'rgba(71, 85, 105, 0.35)';
      for (let i = 0; i < 6; i++) {
        const mx = i * 260 - (cam.x * 0.22) % 260 - 60;
        ctx.beginPath();
        ctx.moveTo(mx, VH); ctx.lineTo(mx + 140, 210 + (i % 2) * 55); ctx.lineTo(mx + 280, VH);
        ctx.fill();
      }
    } else if (s.level === 3) {
      // Distant skyline towers
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      for (let i = 0; i < 9; i++) {
        const bw = 70 + (i % 3) * 28;
        const bh = 220 + ((i * 73) % 180);
        ctx.fillRect(i * 115, VH - bh + (cam.y * 0.12), bw, bh + 180);
      }
    } else if (s.level === 5) {
      // Storm rain streaks
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.25)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 28; i++) {
        const rx = ((i * 71 + worldTime * (s.wind * 1.4 - 90)) % (VW + 120) + VW + 120) % (VW + 120) - 60;
        const ry = ((i * 47 + worldTime * 520) % (VH + 80)) - 40;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + s.wind * 0.08, ry + 18);
        ctx.stroke();
      }
    }

    // Wind lines in L1 & L5
    if (Math.abs(s.wind || 0) > 25) {
      ctx.strokeStyle = s.level === 5 ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        const wx = ((worldTime * s.wind * 3.1 + i * 190) % (VW + 140) + VW + 140) % (VW + 140) - 70;
        const wy = 70 + i * 56;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + Math.sign(s.wind) * 44, wy);
        ctx.stroke();
      }
    }

    // World space
    ctx.save();
    ctx.translate(-cam.x, -cam.y);

    // Platforms
    for (const pl of s.platforms) {
      if (pl.kind === 'seesaw') {
        ctx.save();
        ctx.translate(pl.cx, pl.cy);
        // Pivot stone
        ctx.fillStyle = '#475569';
        ctx.strokeStyle = '#1d2432';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, 0); ctx.lineTo(-16, 26); ctx.lineTo(16, 26); ctx.closePath();
        ctx.fill(); ctx.stroke();
        // Rotating plank
        ctx.rotate(pl.angle);
        ctx.fillStyle = '#b45309';
        drawRoundedRect(-pl.w / 2, -9, pl.w, 18, 6);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fde68a';
        ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
        continue;
      }

      const jx = pl.kind === 'crumble' && pl.state === 'shaking' ? (Math.random() - 0.5) * 6 : 0;
      ctx.save();
      ctx.translate(jx, 0);
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 3;

      if (pl.kind === 'rock') {
        ctx.fillStyle = '#475569';
        drawRoundedRect(pl.x, pl.y, pl.w, pl.h, 10);
        ctx.fill(); ctx.stroke();
        // Grass cap
        ctx.fillStyle = '#22c55e';
        drawRoundedRect(pl.x, pl.y, pl.w, 16, [10, 10, 4, 4]);
        ctx.fill(); ctx.stroke();
      } else if (pl.kind === 'ledge') {
        ctx.fillStyle = '#64748b';
        drawRoundedRect(pl.x, pl.y, pl.w, pl.h, 8);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#4ade80';
        drawRoundedRect(pl.x, pl.y, pl.w, 8, [8, 8, 2, 2]);
        ctx.fill();
      } else if (pl.kind === 'crumble') {
        ctx.fillStyle = pl.state === 'shaking' ? '#fbbf24' : '#92400e';
        drawRoundedRect(pl.x, pl.y, pl.w, pl.h, 6);
        ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pl.x + pl.w * 0.3, pl.y); ctx.lineTo(pl.x + pl.w * 0.4, pl.y + pl.h);
        ctx.moveTo(pl.x + pl.w * 0.72, pl.y); ctx.lineTo(pl.x + pl.w * 0.64, pl.y + pl.h);
        ctx.stroke();
      } else if (pl.kind === 'crane') {
        ctx.fillStyle = '#facc15';
        drawRoundedRect(pl.x, pl.y, pl.w, pl.h, 5);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#1d2432';
        for (let sx = pl.x + 12; sx < pl.x + pl.w - 14; sx += 26) {
          ctx.fillRect(sx, pl.y + 4, 12, pl.h - 8);
        }
      } else if (pl.kind === 'steel') {
        ctx.fillStyle = '#334155';
        drawRoundedRect(pl.x, pl.y, pl.w, pl.h, 6);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f97316';
        ctx.fillRect(pl.x + 4, pl.y + 3, pl.w - 8, 5);
      } else if (pl.kind === 'ruin') {
        ctx.fillStyle = '#64748b';
        drawRoundedRect(pl.x, pl.y, pl.w, pl.h, 8);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#10b981';
        drawRoundedRect(pl.x + 4, pl.y, pl.w - 8, 10, [6, 6, 2, 2]);
        ctx.fill();
      }
      ctx.restore();
    }

    // Spikes
    if (s.spikes) {
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2;
      for (const sp of s.spikes) {
        const cnt = Math.max(2, Math.round(sp.w / 14));
        const sw = sp.w / cnt;
        for (let i = 0; i < cnt; i++) {
          ctx.beginPath();
          ctx.moveTo(sp.x + i * sw, sp.y + sp.h);
          ctx.lineTo(sp.x + (i + 0.5) * sw, sp.y);
          ctx.lineTo(sp.x + (i + 1) * sw, sp.y + sp.h);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
        }
      }
    }

    // Checkpoints (glowing flags)
    if (s.checkpoints) {
      for (const cp of s.checkpoints) {
        ctx.strokeStyle = '#1d2432';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(cp.x, cp.y); ctx.lineTo(cp.x, cp.y - 52); ctx.stroke();
        if (cp.active) {
          ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
          ctx.beginPath(); ctx.arc(cp.x + 12, cp.y - 40, 22, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = cp.active ? '#facc15' : '#cbd5e1';
        ctx.strokeStyle = '#1d2432';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(cp.x, cp.y - 52);
        ctx.lineTo(cp.x + 28, cp.y - 42);
        ctx.lineTo(cp.x, cp.y - 30);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
    }

    // Twin levers (L1)
    if (s.levers) {
      for (const lv of s.levers) {
        ctx.strokeStyle = '#1d2432';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(lv.x, lv.y - 8);
        ctx.lineTo(lv.x + (lv.pulled ? 18 : -18), lv.y - 36);
        ctx.stroke();
        ctx.fillStyle = lv.pulled ? '#10b981' : '#facc15';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(lv.x + (lv.pulled ? 18 : -18), lv.y - 36, 9, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#475569';
        drawRoundedRect(lv.x - 16, lv.y - 10, 32, 10, 4);
        ctx.fill(); ctx.stroke();
      }
    }

    // Gate (L1)
    if (s.gate) {
      const g = s.gate;
      const gy = g.y - g.openProg * 120;
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 3;
      drawRoundedRect(g.x, gy, g.w, g.h, 6);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = s.gateOpen ? '#10b981' : '#ef4444';
      ctx.beginPath(); ctx.arc(g.x + g.w / 2, gy + g.h / 2, 7, 0, Math.PI * 2); ctx.fill();
    }

    // Goal Portal/Beacon
    if (s.goal) {
      const gx = s.goal.x;
      const gy = s.goal.y;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
      ctx.beginPath(); ctx.arc(gx, gy - 36, 36 + Math.sin(worldTime * 4) * 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#10b981';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 3;
      drawRoundedRect(gx - 22, gy - 68, 44, 68, [22, 22, 4, 4]);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('★', gx, gy - 26);
    }

    // Patrolling drones (L3)
    if (s.enemies) {
      for (const en of s.enemies) {
        if (!en.alive) continue;
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = '#1d2432';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(en.x, en.y, en.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(en.x, en.y, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(en.x - 24, en.y - en.r - 6, 48, 4);
      }
    }

    // Falling debris (L3)
    if (s.debris) {
      for (const db of s.debris) {
        if (db.warn > 0) {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.85)';
          ctx.font = '900 22px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('!', db.x, Math.max(cam.y + 34, db.y + 50));
        } else {
          ctx.fillStyle = '#78716c';
          ctx.strokeStyle = '#1d2432';
          ctx.lineWidth = 2.5;
          drawRoundedRect(db.x - db.r, db.y - db.r, db.r * 2, db.r * 2, 6);
          ctx.fill(); ctx.stroke();
        }
      }
    }

    // Lightning (L5)
    if (s.lightning) {
      for (const lt of s.lightning) {
        if (lt.warn > 0) {
          ctx.fillStyle = `rgba(250, 204, 21, ${0.14 + Math.sin(worldTime * 22) * 0.08})`;
          ctx.fillRect(lt.x - 22, 0, 44, s.worldH);
          ctx.fillStyle = '#facc15';
          ctx.font = '900 26px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('⚡', lt.x, cam.y + 54);
        } else {
          ctx.fillStyle = '#fef08a';
          ctx.fillRect(lt.x - 16, 0, 32, s.worldH);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(lt.x - 7, 0, 14, s.worldH);
        }
      }
    }

    // Dynamic Rope & Characters
    drawRope(s);
    drawCharacter(s.players[0], chatBubbles[0]);
    drawCharacter(s.players[1], chatBubbles[1]);
    renderParticles();

    ctx.restore();
  }

  // ---------- RENDER LEVEL 2: RIVER CROSSING ----------
  function renderRiver(s) {
    const boat = s.boat;
    // Banks
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(0, 0, VW, VH);
    // Water channel
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(s.riverLeft, 0, s.riverRight - s.riverLeft, VH);
    // Shore foam
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(s.riverLeft, 0, 8, VH);
    ctx.fillRect(s.riverRight - 8, 0, 8, VH);
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(s.riverLeft, 0); ctx.lineTo(s.riverLeft, VH);
    ctx.moveTo(s.riverRight, 0); ctx.lineTo(s.riverRight, VH);
    ctx.stroke();

    // Flowing water streaks
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const wx = s.riverLeft + 26 + ((i * 89) % (s.riverRight - s.riverLeft - 52));
      const wy = ((boat.y * 1.15 + i * 97) % (VH + 80)) - 40;
      ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx, wy + 28); ctx.stroke();
    }

    // Shore trees
    ctx.fillStyle = '#15803d';
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 8; i++) {
      const ty = ((boat.y * 0.9 + i * 110) % (VH + 120)) - 60;
      ctx.beginPath(); ctx.arc(62, ty, 32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(VW - 62, (ty + 55) % (VH + 120) - 60, 32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // River buoy checkpoints
    for (const cp of s.checkpoints) {
      const cy = -cp.dist + boat.y + 410;
      if (cy < -60 || cy > VH + 60) continue;
      ctx.strokeStyle = cp.active ? '#facc15' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.moveTo(s.riverLeft + 10, cy); ctx.lineTo(s.riverRight - 10, cy); ctx.stroke();
      ctx.setLineDash([]);
      for (const bx of [s.riverLeft + 24, s.riverRight - 24]) {
        ctx.fillStyle = cp.active ? '#facc15' : '#ef4444';
        ctx.strokeStyle = '#1d2432';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(bx, cy, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    // Finish pier
    const goalY = -s.goalDist + boat.y + 410;
    if (goalY > -120 && goalY < VH + 120) {
      ctx.fillStyle = '#b45309';
      drawRoundedRect(s.riverLeft, goalY - 30, s.riverRight - s.riverLeft, 48, 6);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FINISH PIER ★', VW / 2, goalY + 2);
    }

    // Whirlpools
    for (const wp of s.whirlpools) {
      const sy = wp.y + boat.y + 410;
      if (sy < -100 || sy > VH + 100) continue;
      ctx.save();
      ctx.translate(wp.x, sy);
      ctx.rotate(worldTime * 3.2);
      ctx.strokeStyle = 'rgba(224,242,254,0.75)';
      ctx.lineWidth = 4;
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(0, 0, wp.r * (0.35 + k * 0.25), k, k + Math.PI * 1.3);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Rocks
    for (const rk of s.rocks) {
      const sy = rk.y + boat.y + 410;
      if (sy < -60 || sy > VH + 60) continue;
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(rk.x, sy, rk.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath(); ctx.arc(rk.x - rk.r * 0.25, sy - rk.r * 0.25, rk.r * 0.35, 0, Math.PI * 2); ctx.fill();
    }

    // Enemies (crocs / crates)
    for (const en of s.enemies) {
      if (!en.alive) continue;
      const sy = en.y + boat.y + 410;
      if (sy < -60 || sy > VH + 60) continue;
      ctx.fillStyle = en.kind === 'croc' ? '#16a34a' : '#d97706';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2.8;
      if (en.kind === 'croc') {
        drawRoundedRect(en.x - 24, sy - 16, 48, 32, 12);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(en.x - 9, sy - 5, 3.5, 0, Math.PI * 2); ctx.arc(en.x + 9, sy - 5, 3.5, 0, Math.PI * 2); ctx.fill();
      } else {
        drawRoundedRect(en.x - 20, sy - 20, 40, 40, 6);
        ctx.fill(); ctx.stroke();
      }
    }

    // Boat hull
    ctx.save();
    ctx.translate(boat.x, 405);
    ctx.rotate(boat.angle);
    // Oar paddle pulse
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 5;
    const oarSweep = boat.oarPulse > 0 ? 18 : 0;
    ctx.beginPath();
    ctx.moveTo(-26, -8); ctx.lineTo(-56, -8 + oarSweep);
    ctx.moveTo(26, -8); ctx.lineTo(56, -8 + oarSweep);
    ctx.stroke();

    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, -56);
    ctx.quadraticCurveTo(40, -18, 34, 48);
    ctx.lineTo(-34, 48);
    ctx.quadraticCurveTo(-40, -18, 0, -56);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d97706';
    drawRoundedRect(-24, -18, 48, 56, 8);
    ctx.fill(); ctx.stroke();
    ctx.restore();

    // Projectiles
    for (const pr of s.projectiles) {
      ctx.fillStyle = pr.color || '#fef08a';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    drawRope(s);
    drawCharacter(s.players[0], chatBubbles[0]);
    drawCharacter(s.players[1], chatBubbles[1]);
    renderParticles();

    // Compact progress bar at top-center
    const prog = clamp(boat.y / s.goalDist, 0, 1);
    drawProgressBar(prog, '#0ea5e9');
  }

  // ---------- RENDER LEVEL 4: SUNKEN MINECART ----------
  function renderMinecart(s) {
    const cart = s.cart;
    const cartScreenX = 205;

    // Dark mine cavern background
    ctx.fillStyle = '#1e1b26';
    ctx.fillRect(0, 0, VW, VH);

    // Timber supports parallax
    ctx.fillStyle = '#451a03';
    for (let i = 0; i < 6; i++) {
      const tx = ((i * 210 - cart.x * 0.45) % (VW + 210) + VW + 210) % (VW + 210) - 60;
      ctx.fillRect(tx, 0, 26, VH);
    }

    // Molten lava river at bottom
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(0, 445, VW, VH - 445);
    ctx.fillStyle = '#facc15';
    for (let i = 0; i < 10; i++) {
      const lx = ((i * 120 - cart.x * 0.6) % (VW + 120) + VW + 120) % (VW + 120) - 40;
      ctx.beginPath(); ctx.ellipse(lx, 456 + Math.sin(worldTime * 4 + i) * 4, 28, 6, 0, 0, Math.PI * 2); ctx.fill();
    }

    // Dual rail tracks
    for (let lane = 0; lane < 2; lane++) {
      const ly = s.laneY[lane];
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(0, ly, VW, 8);
      ctx.fillStyle = '#78350f';
      for (let i = 0; i < 20; i++) {
        const rx = ((i * 58 - cart.x) % (VW + 58) + VW + 58) % (VW + 58) - 30;
        ctx.fillRect(rx, ly + 6, 16, 10);
      }
      // Draw broken gaps
      for (const h of s.hazards) {
        if (h.kind !== 'gap' || h.lane !== lane) continue;
        const hx = h.x - cart.x + cartScreenX;
        if (hx > VW + 100 || hx + h.w < -100) continue;
        ctx.fillStyle = '#1e1b26';
        ctx.fillRect(hx, ly - 8, h.w, 32);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(hx - 6, ly - 2, 6, 16);
        ctx.fillRect(hx + h.w, ly - 2, 6, 16);
      }
    }

    // Bats & stalactites
    for (const h of s.hazards) {
      if (!h.alive || h.kind === 'gap') continue;
      const hx = h.x - cart.x + cartScreenX;
      if (hx < -80 || hx > VW + 80) continue;
      const hy = s.laneY[h.lane] - 32;
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2.5;
      if (h.kind === 'bat') {
        const flap = Math.sin(worldTime * 14 + h.x) * 10;
        ctx.fillStyle = '#6d28d9';
        ctx.beginPath();
        ctx.moveTo(hx - 24, hy + flap); ctx.lineTo(hx, hy - 8); ctx.lineTo(hx + 24, hy + flap);
        ctx.lineTo(hx, hy + 12); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.arc(hx - 6, hy - 2, 3, 0, Math.PI * 2); ctx.arc(hx + 6, hy - 2, 3, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#78716c';
        ctx.beginPath();
        ctx.moveTo(hx - 18, hy - 26); ctx.lineTo(hx + 18, hy - 26); ctx.lineTo(hx, hy + 30);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }

    // Mine lantern checkpoints
    for (const cp of s.checkpoints) {
      const cpx = cp.dist - cart.x + cartScreenX;
      if (cpx < -60 || cpx > VW + 60) continue;
      ctx.fillStyle = cp.active ? '#facc15' : '#64748b';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2.5;
      drawRoundedRect(cpx - 10, 150, 20, 32, 6);
      ctx.fill(); ctx.stroke();
      if (cp.active) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
        ctx.beginPath(); ctx.arc(cpx, 166, 36, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Minecart body
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 3.5;
    drawRoundedRect(cartScreenX - 42, cart.visualY - 36, 84, 30, 8);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(cartScreenX - 24, cart.visualY - 4, 10, 0, Math.PI * 2);
    ctx.arc(cartScreenX + 24, cart.visualY - 4, 10, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();

    // Projectiles
    for (const pr of s.projectiles) {
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    drawRope(s);
    drawCharacter(s.players[0], chatBubbles[0]);
    drawCharacter(s.players[1], chatBubbles[1]);
    renderParticles();

    // Cavern darkness mask using offscreen destination-out lightmap (clean cone + glow)
    const lx = cartScreenX + 18;
    const ly = cart.visualY - 42;
    const coneLen = 540;
    const spread = 0.34;
    lightCtx.save();
    lightCtx.globalCompositeOperation = 'source-over';
    lightCtx.clearRect(0, 0, lightCanvas.width, lightCanvas.height);
    lightCtx.fillStyle = 'rgba(10, 10, 18, 0.78)';
    lightCtx.fillRect(0, 0, lightCanvas.width, lightCanvas.height);
    lightCtx.globalCompositeOperation = 'destination-out';
    // Soft radial glow around the minecart
    const rg = lightCtx.createRadialGradient(cartScreenX / 2, (cart.visualY - 35) / 2, 16, cartScreenX / 2, (cart.visualY - 35) / 2, 76);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    lightCtx.fillStyle = rg;
    lightCtx.beginPath();
    lightCtx.arc(cartScreenX / 2, (cart.visualY - 35) / 2, 76, 0, Math.PI * 2);
    lightCtx.fill();
    // Forward lantern cone cutout
    const cg = lightCtx.createRadialGradient(lx / 2, ly / 2, 6, lx / 2, ly / 2, coneLen / 2);
    cg.addColorStop(0, 'rgba(0,0,0,1)');
    cg.addColorStop(0.82, 'rgba(0,0,0,0.92)');
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    lightCtx.fillStyle = cg;
    lightCtx.beginPath();
    lightCtx.moveTo(lx / 2, ly / 2);
    lightCtx.lineTo((lx + Math.cos(s.lanternAngle - spread) * coneLen) / 2, (ly + Math.sin(s.lanternAngle - spread) * coneLen) / 2);
    lightCtx.lineTo((lx + Math.cos(s.lanternAngle + spread) * coneLen) / 2, (ly + Math.sin(s.lanternAngle + spread) * coneLen) / 2);
    lightCtx.closePath();
    lightCtx.fill();
    lightCtx.restore();
    ctx.drawImage(lightCanvas, 0, 0, VW, VH);

    // Subtle warm tint inside lantern cone
    ctx.save();
    const g = ctx.createRadialGradient(lx, ly, 12, lx, ly, coneLen);
    g.addColorStop(0, 'rgba(254, 240, 138, 0.25)');
    g.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + Math.cos(s.lanternAngle - spread) * coneLen, ly + Math.sin(s.lanternAngle - spread) * coneLen);
    ctx.lineTo(lx + Math.cos(s.lanternAngle + spread) * coneLen, ly + Math.sin(s.lanternAngle + spread) * coneLen);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Cave exit light near goal
    const goalX = s.goalDist - cart.x + cartScreenX;
    if (goalX < VW + 100) {
      ctx.fillStyle = 'rgba(254, 249, 195, 0.75)';
      ctx.fillRect(goalX, 0, 260, VH);
    }

    drawProgressBar(clamp(cart.x / s.goalDist, 0, 1), '#f59e0b');
  }

  // ---------- RENDER LEVEL 6: FINAL BOSS ----------
  function renderBossLevel(s) {
    // Dramatic crimson dusk sky
    const grad = ctx.createLinearGradient(0, 0, 0, VH);
    grad.addColorStop(0, '#450a0a');
    grad.addColorStop(0.6, '#991b1b');
    grad.addColorStop(1, '#f97316');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VW, VH);

    // Skyline silhouettes
    ctx.fillStyle = 'rgba(24, 24, 27, 0.6)';
    for (let i = 0; i < 8; i++) {
      ctx.fillRect(i * 130 - 10, 250 + (i % 3) * 45, 95, 320);
    }

    // Platforms & spikes
    for (const pl of s.platforms) {
      const jx = pl.kind === 'crumble' && pl.state === 'shaking' ? (Math.random() - 0.5) * 6 : 0;
      ctx.save();
      ctx.translate(jx, 0);
      ctx.fillStyle = pl.kind === 'crumble' ? (pl.state === 'shaking' ? '#fbbf24' : '#7c2d12') : '#334155';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 3;
      drawRoundedRect(pl.x, pl.y, pl.w, pl.h, 8);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f97316';
      ctx.fillRect(pl.x + 4, pl.y + 3, pl.w - 8, 5);
      ctx.restore();
    }

    ctx.fillStyle = '#ef4444';
    ctx.strokeStyle = '#1d2432';
    ctx.lineWidth = 2;
    for (const sp of s.spikes) {
      const cnt = 3; const sw = sp.w / cnt;
      for (let i = 0; i < cnt; i++) {
        ctx.beginPath();
        ctx.moveTo(sp.x + i * sw, sp.y + sp.h);
        ctx.lineTo(sp.x + (i + 0.5) * sw, sp.y);
        ctx.lineTo(sp.x + (i + 1) * sw, sp.y + sp.h);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }

    // Giant Mech Boss Drone
    const b = s.boss;
    if (b.state !== 'dead') {
      // Tether lines from latched player to boss ring
      for (const p of s.players) {
        if (p.latchedToBoss) {
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(p.x + p.w / 2, p.y + p.h * 0.4);
          ctx.lineTo(b.latchX, b.latchY);
          ctx.stroke();
        }
      }

      // Hanging Grapple Latch Ring
      if (b.state === 'latchReady') {
        ctx.strokeStyle = '#1d2432';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(b.x, b.y + 42); ctx.lineTo(b.latchX, b.latchY - 12); ctx.stroke();
        ctx.strokeStyle = b.latchPull > 0 ? '#10b981' : '#facc15';
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(b.latchX, b.latchY, 15, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = '800 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('PULL!', b.latchX, b.latchY + 29);
      }

      // Side thrusters
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 3.5;
      drawRoundedRect(b.x - 86, b.y - 26, 36, 52, 10);
      ctx.fill(); ctx.stroke();
      drawRoundedRect(b.x + 50, b.y - 26, 36, 52, 10);
      ctx.fill(); ctx.stroke();

      // Main armored chassis
      ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : '#334155';
      drawRoundedRect(b.x - 58, b.y - 46, 116, 92, 24);
      ctx.fill(); ctx.stroke();

      // Core (exposed glowing cyan vs closed red visor)
      if (b.state === 'exposed') {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.beginPath(); ctx.arc(b.x, b.y, 44 + Math.sin(worldTime * 16) * 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath(); ctx.arc(b.x, b.y, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath(); ctx.arc(b.x, b.y, 12, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#0f172a';
        drawRoundedRect(b.x - 42, b.y - 14, 84, 28, 12);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(b.x + Math.sin(worldTime * 3) * 18, b.y, 10, 0, Math.PI * 2); ctx.fill();
      }

      // Boss HP bar
      const bw = 340;
      const bx = VW / 2 - bw / 2;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      drawRoundedRect(bx, 54, bw, 18, 9);
      ctx.fill();
      ctx.fillStyle = b.state === 'exposed' ? '#38bdf8' : '#ef4444';
      drawRoundedRect(bx + 2, 56, Math.max(0, (bw - 4) * (b.hp / b.maxHp)), 14, 7);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      drawRoundedRect(bx, 54, bw, 18, 9);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '800 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`MEGA-DRONE · PHASE ${b.phase}`, VW / 2, 66);
    }

    // Projectiles
    for (const pr of s.projectiles) {
      ctx.fillStyle = pr.color || '#38bdf8';
      ctx.strokeStyle = '#1d2432';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    for (const sh of s.bossShots) {
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(sh.x, sh.y, sh.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    drawRope(s);
    drawCharacter(s.players[0], chatBubbles[0]);
    drawCharacter(s.players[1], chatBubbles[1]);
    renderParticles();
  }

  function drawProgressBar(ratio, color) {
    const bw = 220;
    const bx = VW / 2 - bw / 2;
    ctx.fillStyle = 'rgba(29, 36, 50, 0.72)';
    drawRoundedRect(bx, 54, bw, 12, 6);
    ctx.fill();
    ctx.fillStyle = color;
    drawRoundedRect(bx + 2, 56, Math.max(0, (bw - 4) * ratio), 8, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.5;
    drawRoundedRect(bx, 54, bw, 12, 6);
    ctx.stroke();
  }

  // ==================== MAIN FIXED-TIMESTEP LOOP ====================
  let lastFrame = performance.now();
  let acc = 0;

  function tick(now) {
    const rawDt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    worldTime += rawDt;

    if (cam.shake > 0) {
      cam.shake = Math.max(0, cam.shake - rawDt * 28);
    }

    // Chat bubble timers
    for (let i = 0; i < 2; i++) {
      if (chatBubbles[i]) {
        chatBubbles[i].timer -= rawDt;
        if (chatBubbles[i].timer <= 0) chatBubbles[i] = null;
      }
    }

    // Particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.life -= rawDt;
      if (pt.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      pt.vy += (pt.g || 0) * rawDt;
      pt.x += pt.vx * rawDt;
      pt.y += pt.vy * rawDt;
    }

    if (appPhase === 'playing' && state && !net.pausedByDisconnect) {
      if (net.mode === 'online' && net.role === 2) {
        // Guest: send compact input changes (plus low-rate heartbeat), interpolate host snapshot
        const myIn = sampleKeyboardPrimary(prevIn2, false);
        prevIn2 = myIn;
        const enc = encodeInput(myIn);
        if (enc.m !== net.lastInputMask || now - net.lastInputSentAt > 180) {
          net.lastInputMask = enc.m;
          net.lastInputSentAt = now;
          if (net.socket && net.socket.connected) {
            net.socket.emit('in', enc);
          }
        }
        applyInterpolatedSnapshot(state, rawDt);
        updateHudHeart();
      } else {
        // Host (P1) or Local Mode runs authoritative 60 Hz simulation
        acc += rawDt;
        while (acc >= FIXED_DT) {
          acc -= FIXED_DT;
          if (state.restartTimer > 0) {
            state.restartTimer -= FIXED_DT;
            if (state.restartTimer <= 0) respawnAtCheckpoint(state);
          } else if (!state.completed) {
            const in1 = sampleKeyboardPrimary(prevIn1, net.mode === 'local');
            let in2;
            if (net.mode === 'online') {
              in2 = net.remoteInput;
              // consume one-shot edge triggers
              in2.jumpPressed = in2.jump && !prevIn2.jump;
              in2.actionPressed = in2.action && !prevIn2.action;
            } else {
              const p2Manual = now - lastLocalP2KeyTime < 3500;
              in2 = p2Manual ? sampleKeyboardP2Local(prevIn2) : computeLocalAIP2(state, prevIn2);
            }
            prevIn1 = in1;
            prevIn2 = { ...in2 };

            if (state.mode === 'river') stepRiver(state, in1, in2, FIXED_DT);
            else if (state.mode === 'minecart') stepMinecart(state, in1, in2, FIXED_DT);
            else stepPlatformer(state, in1, in2, FIXED_DT);
          }
        }

        updateHudHeart();

        // Broadcast compact state snapshot at ~18 Hz (55 ms)
        if (net.mode === 'online' && net.socket && net.socket.connected && now - net.lastStateSentAt >= 55) {
          net.lastStateSentAt = now;
          net.socket.emit('st', buildSnapshot(state));
        }
      }
    }

    render();
    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
})();
