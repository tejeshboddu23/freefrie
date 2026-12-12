const socket = io();
const lobbyEl = document.getElementById('lobby');
const gameEl = document.getElementById('game');
const connStatus = document.getElementById('conn-status');
const playerNameInput = document.getElementById('player-name');
const playerColorInput = document.getElementById('player-color');
const roomNameInput = document.getElementById('room-name');
const gameModeSelect = document.getElementById('game-mode');
const botLevelSelect = document.getElementById('bot-level');
const createBtn = document.getElementById('create-btn');
const botBtn = document.getElementById('bot-btn');
const roomListEl = document.getElementById('room-list');
const roomTitleEl = document.getElementById('room-title');
const leaveBtn = document.getElementById('leave-btn');
const scoreboardEl = document.getElementById('scoreboard');
const chatMessagesEl = document.getElementById('chat-messages');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

let myId = null;
let state = { players: {}, bullets: [], walls: [] };
const keys = {};
let mouse = { x: 400, y: 250 };

socket.on('connect', () => { connStatus.textContent = 'Online'; connStatus.classList.add('online'); });
socket.on('disconnect', () => { connStatus.textContent = 'Disconnected'; connStatus.classList.remove('online'); });
socket.on('error_msg', (m) => alert(m));

socket.on('room_list', (rooms) => {
  if (!rooms.length) { roomListEl.textContent = 'No active rooms yet.'; return; }
  roomListEl.innerHTML = '';
  rooms.forEach((r) => {
    const div = document.createElement('div');
    div.className = 'room-item';
    div.innerHTML = `<span>${r.name}</span><span>${r.playerCount}/${r.maxPlayers}</span>`;
    div.onclick = () => socket.emit('join_room', { roomId: r.id, playerName: playerNameInput.value.trim() || 'Player', color: playerColorInput.value });
    roomListEl.appendChild(div);
  });
});

createBtn.onclick = () => socket.emit('create_room', { roomName: roomNameInput.value.trim(), playerName: playerNameInput.value.trim() || 'Player', color: playerColorInput.value, vsBot: false, mode: gameModeSelect.value });
botBtn.onclick = () => socket.emit('create_room', { roomName: roomNameInput.value.trim(), playerName: playerNameInput.value.trim() || 'Player', color: playerColorInput.value, vsBot: true, botLevel: botLevelSelect.value, mode: gameModeSelect.value });
leaveBtn.onclick = () => { socket.emit('leave_room'); gameEl.classList.add('hidden'); lobbyEl.classList.remove('hidden'); };

socket.on('joined_room', ({ roomName, playerId }) => {
  myId = playerId;
  roomTitleEl.textContent = roomName;
  lobbyEl.classList.add('hidden');
  gameEl.classList.remove('hidden');
});

socket.on('game_state', (s) => {
  state = s;
  const sorted = Object.values(s.players).sort((a, b) => b.score - a.score);
  scoreboardEl.innerHTML = sorted.map((p) => `<li><span style="color:${p.color}">${p.name}</span><span>${p.score} pts</span></li>`).join('');
});

chatForm.onsubmit = (e) => { e.preventDefault(); if (chatInput.value.trim()) { socket.emit('chat_message', chatInput.value.trim()); chatInput.value = ''; } };
socket.on('chat_message', ({ sender, text }) => { const d = document.createElement('div'); d.innerHTML = `<b style="color:#38bdf8">${sender}:</b> ${text}`; chatMessagesEl.appendChild(d); chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight; });

window.onkeydown = (e) => { keys[e.key.toLowerCase()] = true; };
window.onkeyup = (e) => { keys[e.key.toLowerCase()] = false; };
canvas.onmousemove = (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * (canvas.width / r.width);
  mouse.y = (e.clientY - r.top) * (canvas.height / r.height);
};
canvas.onmousedown = () => {
  const me = state.players[myId];
  if (!me) return;
  socket.emit('player_shoot', { x: me.x, y: me.y, angle: Math.atan2(mouse.y - me.y, mouse.x - me.x) });
};

function loop() {
  const me = state.players[myId];
  if (me && !gameEl.classList.contains('hidden')) {
    let dx = 0, dy = 0;
    if (keys['w'] || keys['arrowup']) dy -= 4;
    if (keys['s'] || keys['arrowdown']) dy += 4;
    if (keys['a'] || keys['arrowleft']) dx -= 4;
    if (keys['d'] || keys['arrowright']) dx += 4;
    if (dx || dy) { me.x += dx; me.y += dy; }
    socket.emit('player_move', { x: me.x, y: me.y, angle: Math.atan2(mouse.y - me.y, mouse.x - me.x) });
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#1e293b';
  for (const w of state.walls || []) ctx.fillRect(w.x, w.y, w.w, w.h);

  for (const b of state.bullets || []) {
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const p of Object.values(state.players || {})) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(p.angle || 0);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(10, -3, 14, 6);
    ctx.restore();
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.name, p.x, p.y - 24);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(p.x - 18, p.y - 20, (36 * p.hp) / 100, 4);
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
