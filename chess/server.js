const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Chess } = require('chess.js');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3001;

app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map();

function getRoomList() {
  const list = [];
  for (const [id, room] of rooms.entries()) {
    list.push({
      id,
      name: room.name,
      players: (room.white ? 1 : 0) + (room.black ? 1 : 0)
    });
  }
  return list;
}

io.on('connection', (socket) => {
  socket.emit('room_list', getRoomList());

  socket.on('create_room', ({ roomName, playerName, vsBot, botLevel, preferredColor, timeMinutes }) => {
    const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    const initialTime = timeMinutes ? Number(timeMinutes) * 60 : 0;
    const level = botLevel || 'medium';
    const room = {
      id: roomId,
      name: roomName || (vsBot ? `vs Bot (${level})` : `Chess ${roomId}`),
      chess: new Chess(),
      white: null,
      black: null,
      vsBot: !!vsBot,
      botLevel: level,
      initialTime,
      whiteTime: initialTime,
      blackTime: initialTime,
      timeoutWinner: null
    };
    rooms.set(roomId, room);
    joinRoom(socket, roomId, playerName, preferredColor);

    if (room.vsBot) {
      if (!room.white) room.white = { id: 'BOT', name: `Nexus Bot (${level})` };
      if (!room.black) room.black = { id: 'BOT', name: `Nexus Bot (${level})` };
      emitBoardState(roomId, room);
      if (room.white.id === 'BOT') {
        setTimeout(() => makeBotMove(roomId, room), 450);
      }
    }

    io.emit('room_list', getRoomList());
  });

  socket.on('join_room', ({ roomId, playerName, preferredColor }) => {
    if (!rooms.has(roomId)) {
      socket.emit('error_msg', 'Room not found.');
      return;
    }
    joinRoom(socket, roomId, playerName, preferredColor);
    io.emit('room_list', getRoomList());
  });

  socket.on('make_move', ({ from, to, promotion }) => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    if (!room || room.timeoutWinner) return;

    const turn = room.chess.turn(); // 'w' or 'b'
    if (turn === 'w' && room.white?.id !== socket.id) return;
    if (turn === 'b' && room.black?.id !== socket.id) return;

    try {
      const move = room.chess.move({ from, to, promotion: promotion || 'q' });
      if (move) {
        emitBoardState(roomId, room);
        const nextTurn = room.chess.turn();
        const botTurn =
          room.vsBot &&
          !room.chess.isGameOver() &&
          ((nextTurn === 'w' && room.white?.id === 'BOT') ||
            (nextTurn === 'b' && room.black?.id === 'BOT'));
        if (botTurn) {
          setTimeout(() => makeBotMove(roomId, room), 450);
        }
      }
    } catch (e) {
      socket.emit('error_msg', 'Illegal move.');
    }
  });

  socket.on('reset_game', () => {
    const roomId = socket.data.roomId;
    const room = rooms.get(roomId);
    if (!room) return;
    room.chess.reset();
    room.whiteTime = room.initialTime;
    room.blackTime = room.initialTime;
    room.timeoutWinner = null;
    emitBoardState(roomId, room);
    if (room.vsBot && room.white?.id === 'BOT') {
      setTimeout(() => makeBotMove(roomId, room), 450);
    }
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

function joinRoom(socket, roomId, playerName, preferredColor) {
  handleLeave(socket);
  const room = rooms.get(roomId);
  socket.join(roomId);
  socket.data.roomId = roomId;
  socket.data.playerName = playerName || 'Player';

  let color = 'spectator';
  if (preferredColor === 'b' && !room.black) {
    room.black = { id: socket.id, name: socket.data.playerName };
    color = 'b';
  } else if (preferredColor === 'w' && !room.white) {
    room.white = { id: socket.id, name: socket.data.playerName };
    color = 'w';
  } else if (!room.white) {
    room.white = { id: socket.id, name: socket.data.playerName };
    color = 'w';
  } else if (!room.black) {
    room.black = { id: socket.id, name: socket.data.playerName };
    color = 'b';
  }

  socket.emit('joined_room', {
    roomId,
    roomName: room.name,
    color
  });

  emitBoardState(roomId, room);
}

function makeBotMove(roomId, room) {
  if (!rooms.has(roomId) || room.chess.isGameOver() || room.timeoutWinner) return;
  const turn = room.chess.turn();
  const isBotTurn =
    (turn === 'w' && room.white?.id === 'BOT') ||
    (turn === 'b' && room.black?.id === 'BOT');
  if (!isBotTurn) return;

  const moves = room.chess.moves({ verbose: true });
  if (!moves.length) return;

  let chosen;
  if (room.botLevel === 'easy') {
    chosen = moves[Math.floor(Math.random() * moves.length)];
  } else if (room.botLevel === 'hard') {
    const pieceValues = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let bestScore = -Infinity;
    let bestMoves = [];
    for (const m of moves) {
      room.chess.move(m);
      let score = 0;
      if (room.chess.isCheckmate()) {
        score = 10000;
      } else {
        // Evaluate material balance from bot's perspective
        const board = room.chess.board();
        for (const row of board) {
          for (const sq of row) {
            if (!sq) continue;
            const val = pieceValues[sq.type] || 0;
            score += sq.color === turn ? val : -val;
          }
        }
        if (room.chess.inCheck()) score += 0.5;
      }
      room.chess.undo();

      if (score > bestScore) {
        bestScore = score;
        bestMoves = [m];
      } else if (score === bestScore) {
        bestMoves.push(m);
      }
    }
    chosen = bestMoves[Math.floor(Math.random() * bestMoves.length)];
  } else {
    // Medium: prefer captures or checks
    const goodMoves = moves.filter((m) => m.captured || m.san.includes('+'));
    const pool = goodMoves.length ? goodMoves : moves;
    chosen = pool[Math.floor(Math.random() * pool.length)];
  }

  room.chess.move(chosen);
  emitBoardState(roomId, room);
}

function emitBoardState(roomId, room) {
  let status = `${room.chess.turn() === 'w' ? 'White' : 'Black'}'s turn`;
  if (room.timeoutWinner) {
    status = `Time out! ${room.timeoutWinner} wins!`;
  } else if (room.chess.isCheckmate()) {
    status = `Checkmate! ${room.chess.turn() === 'w' ? 'Black' : 'White'} wins!`;
  } else if (room.chess.isDraw()) {
    status = 'Draw!';
  } else if (room.chess.inCheck()) {
    status += ' (Check!)';
  }

  io.to(roomId).emit('board_state', {
    fen: room.chess.fen(),
    turn: room.chess.turn(),
    status,
    white: room.white?.name || 'Waiting...',
    black: room.black?.name || 'Waiting...',
    whiteTime: room.whiteTime,
    blackTime: room.blackTime,
    hasTimer: room.initialTime > 0
  });
}

// 1-second Chess Clock loop
setInterval(() => {
  for (const [roomId, room] of rooms.entries()) {
    if (
      room.initialTime <= 0 ||
      room.timeoutWinner ||
      room.chess.isGameOver() ||
      !room.white ||
      !room.black
    ) {
      continue;
    }

    if (room.chess.turn() === 'w') {
      room.whiteTime = Math.max(0, room.whiteTime - 1);
      if (room.whiteTime === 0) room.timeoutWinner = 'Black';
    } else {
      room.blackTime = Math.max(0, room.blackTime - 1);
      if (room.blackTime === 0) room.timeoutWinner = 'White';
    }

    emitBoardState(roomId, room);
  }
}, 1000);

function handleLeave(socket) {
  const roomId = socket.data.roomId;
  if (!roomId) return;
  const room = rooms.get(roomId);
  if (room) {
    if (room.white?.id === socket.id) room.white = null;
    if (room.black?.id === socket.id) room.black = null;
    socket.leave(roomId);
    if (!room.white && !room.black) {
      rooms.delete(roomId);
    } else {
      emitBoardState(roomId, room);
    }
    io.emit('room_list', getRoomList());
  }
  socket.data.roomId = null;
}

server.listen(PORT, () => {
  console.log(`Multiplayer Chess running at http://localhost:${PORT}`);
});
