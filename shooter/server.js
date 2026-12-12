


const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const ARENA_WIDTH = 800;
const ARENA_HEIGHT = 500;

const WALLS = [
  { x: 180, y: 120, w: 40, h: 140 },
  { x: 580, y: 240, w: 40, h: 140 },
  { x: 340, y: 220, w: 120, h: 40 }
];

function collidesWithWall(x, y, radius) {
  return WALLS.some(
    (w) =>
      x + radius > w.x &&
      x - radius < w.x + w.w &&
      y + radius > w.y &&
      y - radius < w.y + w.h
  );
}

app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map();

function getPublicRoomList() {
  const list = [];
  for (const [id, room] of rooms.entries()) {
    list.push({
      id,
      name: room.name,
      mode: room.mode,
      playerCount: Object.keys(room.players).length,
      maxPlayers: room.maxPlayers
    });
  }
  return list;
}

io.on('connection', (socket) => {
  socket.emit('room_list', getPublicRoomList());

  socket.on('create_room', ({ roomName, playerName, color, vsBot, botLevel, mode }) => {
    const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    const gameMode = mode === '1v1' ? '1v1' : '2v2';
    const maxPlayers = gameMode === '1v1' ? 2 : 4;
    const room = {
      id: roomId,
      name: roomName || (vsBot ? `vs Bot (${botLevel || 'medium'})` : `${gameMode} Arena ${roomId}`),
      mode: gameMode,
      maxPlayers,
      players: {},
      bullets: [],
      powerUps: [],
      lastPowerUpSpawn: Date.now(),
      vsBot: !!vsBot,
      botLevel: botLevel || 'medium'
    };

    if (room.vsBot) {
      room.players['BOT-1'] = {
        id: 'BOT-1',
        name: `Enemy Bot (${room.botLevel})`,
        team: 'red',
        color: '#ef4444',
        x: 650,
        y: 250,
        angle: Math.PI,
        hp: 100,
        score: 0,
        isBot: true,
        lastShot: 0,
        vx: 2,
        vy: 2
      };
    }

    rooms.set(roomId, room);
    joinRoom(socket, roomId, playerName, color);
    io.emit('room_list', getPublicRoomList());
  });

  socket.on('join_room', ({ roomId, playerName, color }) => {
    const room = rooms.get(roomId);
    if (!room) return socket.emit('error_msg', 'Room not found.');
    if (Object.keys(room.players).length >= room.maxPlayers) {
      return socket.emit('error_msg', `Room is full (max ${room.maxPlayers} players).`);
    }
    joinRoom(socket, roomId, playerName, color);
    io.emit('room_list', getPublicRoomList());
  });

  socket.on('player_move', ({ x, y, angle }) => {
    const room = rooms.get(socket.data.roomId);
    if (!room || !room.players[socket.id]) return;
    const p = room.players[socket.id];
    const nx = Math.max(20, Math.min(ARENA_WIDTH - 20, x));
    const ny = Math.max(20, Math.min(ARENA_HEIGHT - 20, y));
    if (!collidesWithWall(nx, ny, 16)) {
      p.x = nx;
      p.y = ny;
    }
    p.angle = angle;
  });

  socket.on('player_shoot', ({ x, y, angle }) => {
    const room = rooms.get(socket.data.roomId);
    if (!room || !room.players[socket.id]) return;
    room.bullets.push({
      id: `${socket.id}-${Date.now()}-${Math.random()}`,
      ownerId: socket.id,
      x,
      y,
      vx: Math.cos(angle) * 10,
      vy: Math.sin(angle) * 10,
      color: room.players[socket.id].color
    });
  });

  socket.on('chat_message', (text) => {
    const roomId = socket.data.roomId;
    if (!roomId || !text || !text.trim()) return;
    io.to(roomId).emit('chat_message', {
      sender: socket.data.playerName || 'Player',
      text: text.trim().slice(0, 200)
    });
  });

  socket.on('leave_room', () => handleLeave(socket));
  socket.on('disconnect', () => handleLeave(socket));
});

function joinRoom(socket, roomId, playerName, color) {
  handleLeave(socket);
  const room = rooms.get(roomId);
  socket.join(roomId);
  socket.data.roomId = roomId;
  socket.data.playerName = playerName || 'Player';

  const blueCount = Object.values(room.players).filter((p) => p.team === 'blue').length;
  const redCount = Object.values(room.players).filter((p) => p.team === 'red').length;
  const team = blueCount <= redCount ? 'blue' : 'red';

  room.players[socket.id] = {
    id: socket.id,
    name: `${socket.data.playerName} (${team.toUpperCase()})`,
    team,
    color: team === 'blue' ? '#38bdf8' : '#ef4444',
    x: team === 'blue' ? 100 : 700,
    y: 200 + Math.floor(Math.random() * 100),
    angle: team === 'blue' ? 0 : Math.PI,
    hp: 100,
    score: 0
  };

  socket.emit('joined_room', { roomId, roomName: room.name, playerId: socket.id });
}

function handleLeave(socket) {
  const roomId = socket.data.roomId;
  if (!roomId) return;
  const room = rooms.get(roomId);
  if (room) {
    delete room.players[socket.id];
    socket.leave(roomId);
    const humans = Object.values(room.players).filter((p) => !p.isBot);
    if (humans.length === 0) rooms.delete(roomId);
    io.emit('room_list', getPublicRoomList());
  }
  socket.data.roomId = null;
}

// 30 FPS Game Loop
setInterval(() => {
  const now = Date.now();
  for (const [roomId, room] of rooms.entries()) {
    // AI Bot Logic
    const bot = room.players['BOT-1'];
    if (bot) {
      const humans = Object.values(room.players).filter((p) => !p.isBot);
      if (humans.length > 0) {
        const target = humans[0];
        const speed = room.botLevel === 'hard' ? 3.2 : room.botLevel === 'medium' ? 2.2 : 1.2;
        const fireRate = room.botLevel === 'hard' ? 450 : room.botLevel === 'medium' ? 850 : 1400;
        const spread = room.botLevel === 'hard' ? 0.05 : room.botLevel === 'medium' ? 0.2 : 0.45;

        const nx = bot.x + (bot.vx > 0 ? speed : -speed);
        const ny = bot.y + (bot.vy > 0 ? speed : -speed);
        if (nx < 30 || nx > ARENA_WIDTH - 30 || collidesWithWall(nx, bot.y, 16)) bot.vx *= -1;
        else bot.x = nx;
        if (ny < 30 || ny > ARENA_HEIGHT - 30 || collidesWithWall(bot.x, ny, 16)) bot.vy *= -1;
        else bot.y = ny;

        const aimAngle = Math.atan2(target.y - bot.y, target.x - bot.x);
        bot.angle = aimAngle;

        if (now - bot.lastShot > fireRate) {
          bot.lastShot = now;
          const shotAngle = aimAngle + (Math.random() - 0.5) * spread;
          room.bullets.push({
            id: `BOT-${now}-${Math.random()}`,
            ownerId: 'BOT-1',
            x: bot.x,
            y: bot.y,
            vx: Math.cos(shotAngle) * 9,
            vy: Math.sin(shotAngle) * 9,
            color: '#ef4444'
          });
        }
      }
    }

    // Bullets
    const remaining = [];
    for (const b of room.bullets) {
      b.x += b.vx;
      b.y += b.vy;
      if (b.x < 0 || b.x > ARENA_WIDTH || b.y < 0 || b.y > ARENA_HEIGHT || collidesWithWall(b.x, b.y, 4)) {
        continue;
      }
      let hit = false;
      const shooter = room.players[b.ownerId];
      for (const [pid, p] of Object.entries(room.players)) {
        if (pid === b.ownerId) continue;
        if (shooter && shooter.team === p.team) continue; // No friendly fire
        const dx = p.x - b.x;
        const dy = p.y - b.y;
        if (dx * dx + dy * dy < 22 * 22) {
          hit = true;
          p.hp -= 20;
          if (p.hp <= 0) {
            p.hp = 100;
            p.x = Math.floor(Math.random() * (ARENA_WIDTH - 100)) + 50;
            p.y = Math.floor(Math.random() * (ARENA_HEIGHT - 100)) + 50;
            if (room.players[b.ownerId]) room.players[b.ownerId].score += 1;
          }
          break;
        }
      }
      if (!hit) remaining.push(b);
    }
    room.bullets = remaining;

    io.to(roomId).emit('game_state', {
      players: room.players,
      bullets: room.bullets,
      walls: WALLS
    });
  }
}, 1000 / 30);

server.listen(PORT, () => {
  console.log(`Nexus Arena Shooter running at http://localhost:${PORT}`);
});
