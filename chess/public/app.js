const socket = io();

const lobbyEl = document.getElementById('lobby');
const gameEl = document.getElementById('game');
const connStatus = document.getElementById('conn-status');
const playerNameInput = document.getElementById('player-name');
const roomNameInput = document.getElementById('room-name');
const playerColorSelect = document.getElementById('player-color');
const timeControlSelect = document.getElementById('time-control');
const botLevelSelect = document.getElementById('bot-level');
const createBtn = document.getElementById('create-btn');
const botBtn = document.getElementById('bot-btn');
const roomListEl = document.getElementById('room-list');

const roomTitleEl = document.getElementById('room-title');
const myRoleEl = document.getElementById('my-role');
const gameStatusEl = document.getElementById('game-status');
const whiteNameEl = document.getElementById('white-name');
const blackNameEl = document.getElementById('black-name');
const whiteTimerEl = document.getElementById('white-timer');
const blackTimerEl = document.getElementById('black-timer');
const boardEl = document.getElementById('board');
const resetBtn = document.getElementById('reset-btn');
const leaveBtn = document.getElementById('leave-btn');
const chatMessagesEl = document.getElementById('chat-messages');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const checkmateOverlay = document.getElementById('checkmate-overlay');
const checkmateWinnerEl = document.getElementById('checkmate-winner');
const playAgainBtn = document.getElementById('play-again-btn');
const closeOverlayBtn = document.getElementById('close-overlay-btn');
const promotionOverlay = document.getElementById('promotion-overlay');
let pendingPromotionMove = null;

document.querySelectorAll('.promo-btn').forEach((btn) => {
  btn.onclick = () => {
    if (!pendingPromotionMove) return;
    socket.emit('make_move', {
      from: pendingPromotionMove.from,
      to: pendingPromotionMove.to,
      promotion: btn.dataset.piece
    });
    pendingPromotionMove = null;
    promotionOverlay.classList.add('hidden');
  };
});

const PIECES = {
  P: '♙', R: '♖', N: '♘', B: '♗', Q: '♕', K: '♔',
  p: '♟', r: '♜', n: '♞', b: '♝', q: '♛', k: '♚'
};

let myColor = 'spectator';
let selectedSq = null;
let currentFen = '';

socket.on('connect', () => {
  connStatus.textContent = 'Online';
  connStatus.classList.add('online');
});

socket.on('disconnect', () => {
  connStatus.textContent = 'Disconnected';
  connStatus.classList.remove('online');
});

socket.on('error_msg', (msg) => alert(msg));

socket.on('room_list', (rooms) => {
  if (!rooms.length) {
    roomListEl.textContent = 'No active rooms yet.';
    return;
  }
  roomListEl.innerHTML = '';
  rooms.forEach((r) => {
    const div = document.createElement('div');
    div.className = 'room-item';
    div.innerHTML = `<span>${r.name}</span><span>${r.players}/2 players</span>`;
    div.onclick = () => {
      socket.emit('join_room', {
        roomId: r.id,
        playerName: playerNameInput.value.trim() || 'Player',
        preferredColor: playerColorSelect.value
      });
    };
    roomListEl.appendChild(div);
  });
});

createBtn.onclick = () => {
  socket.emit('create_room', {
    roomName: roomNameInput.value.trim(),
    playerName: playerNameInput.value.trim() || 'Player',
    vsBot: false,
    preferredColor: playerColorSelect.value,
    timeMinutes: timeControlSelect.value
  });
};

botBtn.onclick = () => {
  socket.emit('create_room', {
    roomName: roomNameInput.value.trim(),
    playerName: playerNameInput.value.trim() || 'Player',
    vsBot: true,
    botLevel: botLevelSelect.value,
    preferredColor: playerColorSelect.value,
    timeMinutes: timeControlSelect.value
  });
};

leaveBtn.onclick = () => {
  socket.emit('leave_room');
  gameEl.classList.add('hidden');
  lobbyEl.classList.remove('hidden');
  chatMessagesEl.innerHTML = '';
};

resetBtn.onclick = () => socket.emit('reset_game');
playAgainBtn.onclick = () => {
  checkmateOverlay.classList.add('hidden');
  socket.emit('reset_game');
};
closeOverlayBtn.onclick = () => checkmateOverlay.classList.add('hidden');

socket.on('joined_room', ({ roomName, color }) => {
  myColor = color;
  roomTitleEl.textContent = roomName;
  myRoleEl.textContent = color === 'w' ? 'White' : color === 'b' ? 'Black' : 'Spectator';
  lobbyEl.classList.add('hidden');
  gameEl.classList.remove('hidden');
});

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

socket.on('board_state', ({ fen, status, white, black, whiteTime, blackTime, hasTimer }) => {
  const boardChanged = fen !== currentFen;
  currentFen = fen;
  gameStatusEl.textContent = status;
  whiteNameEl.textContent = white;
  blackNameEl.textContent = black;
  if (hasTimer) {
    whiteTimerEl.textContent = formatTime(whiteTime);
    blackTimerEl.textContent = formatTime(blackTime);
    whiteTimerEl.style.display = 'inline-block';
    blackTimerEl.style.display = 'inline-block';
  } else {
    whiteTimerEl.style.display = 'none';
    blackTimerEl.style.display = 'none';
  }
  if (boardChanged) {
    selectedSq = null;
    renderBoard();
  }
  if (status.startsWith('Checkmate!')) {
    checkmateWinnerEl.textContent = status.replace('Checkmate! ', '');
    checkmateOverlay.classList.remove('hidden');
  } else {
    checkmateOverlay.classList.add('hidden');
  }
});

chatForm.onsubmit = (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  socket.emit('chat_message', text);
  chatInput.value = '';
};

socket.on('chat_message', ({ sender, text }) => {
  const div = document.createElement('div');
  div.innerHTML = `<b style="color:#38bdf8">${sender}:</b> ${text}`;
  chatMessagesEl.appendChild(div);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
});

function parseFenBoard(fen) {
  const rows = fen.split(' ')[0].split('/');
  return rows.map((row) => {
    const arr = [];
    for (const ch of row) {
      if (isNaN(ch)) arr.push(ch);
      else for (let i = 0; i < Number(ch); i++) arr.push(null);
    }
    return arr;
  });
}

function renderBoard() {
  const grid = parseFenBoard(currentFen);
  boardEl.innerHTML = '';
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  const rowOrder = myColor === 'b' ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colOrder = myColor === 'b' ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  for (const r of rowOrder) {
    for (const c of colOrder) {
      const sqName = `${files[c]}${8 - r}`;
      const sq = document.createElement('div');
      sq.className = `sq ${(r + c) % 2 === 0 ? 'light' : 'dark'}`;
      if (selectedSq === sqName) sq.classList.add('selected');

      const piece = grid[r][c];
      if (piece) sq.textContent = PIECES[piece];

      sq.onclick = () => handleSquareClick(sqName);
      boardEl.appendChild(sq);
    }
  }
}

function handleSquareClick(sqName) {
  if (myColor === 'spectator') return;
  if (!selectedSq) {
    selectedSq = sqName;
    renderBoard();
  } else if (selectedSq === sqName) {
    selectedSq = null;
    renderBoard();
  } else {
    const grid = parseFenBoard(currentFen);
    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const fromCol = files.indexOf(selectedSq[0]);
    const fromRow = 8 - Number(selectedSq[1]);
    const movingPiece = grid[fromRow]?.[fromCol];
    const targetRank = sqName[1];

    const isPawnPromotion =
      (movingPiece === 'P' && targetRank === '8') ||
      (movingPiece === 'p' && targetRank === '1');

    if (isPawnPromotion) {
      pendingPromotionMove = { from: selectedSq, to: sqName };
      promotionOverlay.classList.remove('hidden');
    } else {
      socket.emit('make_move', { from: selectedSq, to: sqName, promotion: 'q' });
    }
    selectedSq = null;
    renderBoard();
  }
}
