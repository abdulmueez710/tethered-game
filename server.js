'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);

// Tuned for low-bandwidth / mobile networks: compact payloads, fast ping recovery
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  },
  perMessageDeflate: false, // tiny JSON packets are faster without zlib overhead
  pingInterval: 10000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e5
});

const PORT = process.env.PORT || 3000;
const RECONNECT_GRACE_MS = 60000; // Keep disconnected player's slot for 60s
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000; // Clean up idle empty rooms after 10 min

// Serve only the public client files (do not expose server.js / package.json)
const PUBLIC_FILES = new Set(['index.html', 'style.css', 'game.js']);

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/health', (_req, res) => {
  res.status(200).json({ ok: true, rooms: rooms.size });
});

app.get('/:file', (req, res, next) => {
  const file = req.params.file;
  if (PUBLIC_FILES.has(file)) {
    return res.sendFile(path.join(__dirname, file));
  }
  return next();
});

app.use((_req, res) => {
  res.status(404).send('Not found');
});

/**
 * Room store:
 * code -> {
 *   code: string,
 *   createdAt: number,
 *   phase: 'lobby' | 'level_select' | 'playing' | 'victory',
 *   currentLevel: number,
 *   hostUnlockedLevel: number,
 *   locked: boolean,
 *   players: {
 *     1: { sessionId, socketId, connected, disconnectTimer, name } | null,
 *     2: { sessionId, socketId, connected, disconnectTimer, name } | null
 *   },
 *   cleanupTimer: Timeout | null
 * }
 */
const rooms = new Map();

function generateRoomCode() {
  for (let i = 0; i < 50; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  // Fallback if map is densely populated
  for (let c = 1000; c <= 9999; c++) {
    const code = String(c);
    if (!rooms.has(code)) return code;
  }
  return null;
}

function sanitizeCode(raw) {
  return String(raw || '').replace(/\D/g, '').slice(0, 4);
}

function sanitizeSessionId(raw) {
  const s = String(raw || '').trim().slice(0, 64);
  return s || null;
}

function getRoomStatus(room) {
  const p1 = room.players[1];
  const p2 = room.players[2];
  return {
    code: room.code,
    phase: room.phase,
    currentLevel: room.currentLevel,
    hostUnlockedLevel: room.hostUnlockedLevel,
    locked: room.locked,
    p1Connected: Boolean(p1 && p1.connected),
    p2Connected: Boolean(p2 && p2.connected),
    playerCount: (p1 ? 1 : 0) + (p2 ? 1 : 0)
  };
}

function destroyRoom(code) {
  const room = rooms.get(code);
  if (!room) return;
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  for (const role of [1, 2]) {
    if (room.players[role] && room.players[role].disconnectTimer) {
      clearTimeout(room.players[role].disconnectTimer);
    }
  }
  rooms.delete(code);
}

function scheduleCleanupIfEmpty(room) {
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
  const anyConnected =
    (room.players[1] && room.players[1].connected) ||
    (room.players[2] && room.players[2].connected);
  if (!anyConnected) {
    room.cleanupTimer = setTimeout(() => {
      destroyRoom(room.code);
    }, EMPTY_ROOM_TTL_MS);
  }
}

function getSocketRole(room, socketId) {
  if (room.players[1] && room.players[1].socketId === socketId) return 1;
  if (room.players[2] && room.players[2].socketId === socketId) return 2;
  return null;
}

function detachSocketFromOldRoom(socket) {
  const oldCode = socket.data.roomCode;
  if (!oldCode) return;
  const room = rooms.get(oldCode);
  socket.leave(oldCode);
  socket.data.roomCode = null;
  socket.data.role = null;
  if (!room) return;
  const role = getSocketRole(room, socket.id);
  if (!role) return;
  const slot = room.players[role];
  if (slot && slot.disconnectTimer) {
    clearTimeout(slot.disconnectTimer);
    slot.disconnectTimer = null;
  }
  room.players[role] = null;
  // If nobody left, clean up quickly
  if (!room.players[1] && !room.players[2]) {
    destroyRoom(room.code);
  } else {
    // Partner left intentionally
    io.to(room.code).emit('partnerLeft', { role, room: getRoomStatus(room) });
  }
}

io.on('connection', (socket) => {
  socket.data.roomCode = null;
  socket.data.role = null;

  // Player 1 creates a new 4-digit room
  socket.on('createRoom', (payload, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    detachSocketFromOldRoom(socket);

    const code = generateRoomCode();
    if (!code) {
      return reply({ ok: false, error: 'Server is full. Try again shortly.' });
    }

    const sessionId = sanitizeSessionId(payload && payload.sessionId) || socket.id;
    const unlocked = Math.max(1, Math.min(6, Number(payload && payload.unlockedLevel) || 1));

    const room = {
      code,
      createdAt: Date.now(),
      phase: 'lobby',
      currentLevel: 1,
      hostUnlockedLevel: unlocked,
      locked: false,
      players: {
        1: { sessionId, socketId: socket.id, connected: true, disconnectTimer: null },
        2: null
      },
      cleanupTimer: null
    };

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = 1;

    reply({ ok: true, role: 1, room: getRoomStatus(room) });
  });

  // Player 2 joins (or either player reconnects with matching sessionId)
  socket.on('joinRoom', (payload, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    const code = sanitizeCode(payload && payload.code);
    const sessionId = sanitizeSessionId(payload && payload.sessionId) || socket.id;

    if (code.length !== 4) {
      return reply({ ok: false, error: 'Enter a valid 4-digit room code.' });
    }

    const room = rooms.get(code);
    if (!room) {
      return reply({ ok: false, error: 'Room not found. Check the 4-digit code.' });
    }

    // Check if this client is reconnecting to an existing slot
    for (const r of [1, 2]) {
      const slot = room.players[r];
      if (slot && slot.sessionId === sessionId) {
        if (slot.disconnectTimer) {
          clearTimeout(slot.disconnectTimer);
          slot.disconnectTimer = null;
        }
        if (room.cleanupTimer) {
          clearTimeout(room.cleanupTimer);
          room.cleanupTimer = null;
        }
        slot.socketId = socket.id;
        slot.connected = true;

        socket.join(code);
        socket.data.roomCode = code;
        socket.data.role = r;

        const status = getRoomStatus(room);
        socket.to(code).emit('partnerReconnected', { role: r, room: status });
        return reply({ ok: true, role: r, reconnected: true, room: status });
      }
    }

    // Strictly 2 players: lock once both slots are taken
    if (room.locked || (room.players[1] && room.players[2])) {
      return reply({ ok: false, error: 'Room is full (2/2 players). This room is locked.' });
    }

    detachSocketFromOldRoom(socket);

    const assignedRole = !room.players[1] ? 1 : 2;
    room.players[assignedRole] = {
      sessionId,
      socketId: socket.id,
      connected: true,
      disconnectTimer: null
    };

    if (room.players[1] && room.players[2]) {
      room.locked = true;
      if (room.phase === 'lobby') {
        room.phase = 'level_select';
      }
    }

    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }

    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = assignedRole;

    const status = getRoomStatus(room);
    io.to(code).emit('roomReady', { room: status });
    reply({ ok: true, role: assignedRole, reconnected: false, room: status });
  });

  // Update host's highest unlocked level (for Level Select screen)
  socket.on('syncUnlocked', (payload) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room || socket.data.role !== 1) return;
    const lvl = Math.max(1, Math.min(6, Number(payload && payload.unlockedLevel) || 1));
    if (lvl > room.hostUnlockedLevel) {
      room.hostUnlockedLevel = lvl;
      io.to(code).emit('roomUpdated', { room: getRoomStatus(room) });
    }
  });

  // Host selects a level to start
  socket.on('startLevel', (payload) => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room || socket.data.role !== 1) return;
    const level = Math.max(1, Math.min(6, Number(payload && payload.level) || 1));
    if (level > room.hostUnlockedLevel) return; // enforce unlock progression
    room.currentLevel = level;
    room.phase = 'playing';
    io.to(code).emit('levelStarted', { level, room: getRoomStatus(room) });
  });

  // Return both players to Level Select screen
  socket.on('openLevelSelect', () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    room.phase = 'level_select';
    io.to(code).emit('levelSelectOpened', { room: getRoomStatus(room) });
  });

  // Restart current level
  socket.on('restartLevel', () => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room) return;
    room.phase = 'playing';
    io.to(code).emit('levelRestarted', { level: room.currentLevel });
  });

  // Level 2 & 4 Swap Roles
  socket.on('swapRoles', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    io.to(code).emit('rolesSwapped', { by: socket.data.role });
  });

  // Quick Chat bubble relay (instant, tiny payload)
  socket.on('quickChat', (payload) => {
    const code = socket.data.roomCode;
    if (!code) return;
    const allowed = new Set(['jump', 'wait', 'pull', 'go', 'help', 'look']);
    const msg = payload && allowed.has(payload.id) ? payload.id : null;
    if (!msg) return;
    io.to(code).emit('quickChat', {
      role: socket.data.role,
      id: msg,
      t: Date.now()
    });
  });

  // High-frequency compact input relay (Player 2 -> Player 1 host)
  socket.on('in', (data) => {
    const code = socket.data.roomCode;
    if (!code) return;
    socket.volatile.to(code).emit('in', data);
  });

  // Authoritative compact state snapshot relay (Player 1 host -> Player 2 guest)
  socket.on('st', (data) => {
    const code = socket.data.roomCode;
    if (!code || socket.data.role !== 1) return;
    socket.volatile.to(code).emit('st', data);
  });

  // Reliable game event relay (SFX, checkpoint, level beat, revive, etc.)
  socket.on('ev', (data) => {
    const code = socket.data.roomCode;
    if (!code) return;
    if (data && data.type === 'levelComplete') {
      const room = rooms.get(code);
      if (room) {
        const nextLvl = Math.min(6, (Number(data.level) || room.currentLevel) + 1);
        if (nextLvl > room.hostUnlockedLevel) {
          room.hostUnlockedLevel = nextLvl;
        }
      }
    }
    socket.to(code).emit('ev', data);
  });

  // Explicit leave room
  socket.on('leaveRoom', () => {
    detachSocketFromOldRoom(socket);
  });

  // Handle network drop with 60s reconnect grace window
  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const role = getSocketRole(room, socket.id);
    if (!role) return;

    const slot = room.players[role];
    slot.connected = false;
    slot.socketId = null;

    if (slot.disconnectTimer) clearTimeout(slot.disconnectTimer);
    slot.disconnectTimer = setTimeout(() => {
      const activeRoom = rooms.get(code);
      if (!activeRoom) return;
      const activeSlot = activeRoom.players[role];
      if (activeSlot && !activeSlot.connected) {
        activeRoom.players[role] = null;
        if (!activeRoom.players[1] && !activeRoom.players[2]) {
          destroyRoom(code);
        } else {
          activeRoom.locked = false;
          io.to(code).emit('partnerTimedOut', { role, room: getRoomStatus(activeRoom) });
        }
      }
    }, RECONNECT_GRACE_MS);

    socket.to(code).emit('partnerDisconnected', {
      role,
      graceMs: RECONNECT_GRACE_MS,
      room: getRoomStatus(room)
    });

    scheduleCleanupIfEmpty(room);
  });
});

server.listen(PORT, () => {
  console.log(`Tethered server running on http://localhost:${PORT}`);
});
