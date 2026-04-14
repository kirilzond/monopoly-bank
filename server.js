const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, 'public')));

// In-memory games store
const games = {};

function broadcast(code, data) {
  const game = games[code];
  if (!game) return;
  const msg = JSON.stringify(data);
  game.clients.forEach(ws => {
    if (ws.readyState === 1) ws.send(msg);
  });
}

wss.on('connection', (ws) => {
  let myCode = null;
  let myId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'create') {
      const code = String(Math.floor(1000 + Math.random() * 9000));
      myCode = code;
      myId = 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      games[code] = {
        code,
        started: false,
        players: {},
        transactions: [],
        clients: new Set()
      };
      games[code].clients.add(ws);
      games[code].players[myId] = {
        id: myId,
        name: msg.name,
        balance: 1500,
        color: msg.color,
        joinedAt: Date.now()
      };
      ws.send(JSON.stringify({ type: 'joined', code, myId, game: sanitize(games[code]) }));
    }

    if (msg.type === 'join') {
      const game = games[msg.code];
      if (!game) { ws.send(JSON.stringify({ type: 'error', text: 'משחק לא נמצא' })); return; }
      myCode = msg.code;
      myId = 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      game.clients.add(ws);
      game.players[myId] = {
        id: myId,
        name: msg.name,
        balance: 1500,
        color: msg.color,
        joinedAt: Date.now()
      };
      ws.send(JSON.stringify({ type: 'joined', code: myCode, myId, game: sanitize(game) }));
      broadcast(myCode, { type: 'update', game: sanitize(game) });
    }

    if (msg.type === 'start') {
      const game = games[myCode];
      if (!game) return;
      game.started = true;
      broadcast(myCode, { type: 'update', game: sanitize(game) });
    }

    if (msg.type === 'transfer') {
      const game = games[myCode];
      if (!game) return;
      const { toId, amount, note } = msg;
      const from = game.players[myId];
      const to = game.players[toId];
      if (!from || !to || amount <= 0 || from.balance < amount) {
        ws.send(JSON.stringify({ type: 'error', text: 'העברה נכשלה' })); return;
      }
      from.balance -= amount;
      to.balance += amount;
      game.transactions.push({ from: myId, to: toId, amount, note: note || '', ts: Date.now() });
      broadcast(myCode, { type: 'update', game: sanitize(game) });
    }

    if (msg.type === 'bank') {
      const game = games[myCode];
      if (!game) return;
      const { action, amount } = msg;
      const player = game.players[myId];
      if (!player || amount <= 0) return;
      if (action === 'deposit' && player.balance < amount) {
        ws.send(JSON.stringify({ type: 'error', text: 'אין מספיק כסף' })); return;
      }
      player.balance += action === 'withdraw' ? amount : -amount;
      game.transactions.push({
        from: action === 'withdraw' ? 'bank' : myId,
        to: action === 'withdraw' ? myId : 'bank',
        amount,
        note: action === 'withdraw' ? 'משיכה מהבנק' : 'הפקדה לבנק',
        ts: Date.now()
      });
      broadcast(myCode, { type: 'update', game: sanitize(game) });
    }

    if (msg.type === 'salary') {
      const game = games[myCode];
      if (!game) return;
      game.players[myId].balance += 200;
      game.transactions.push({ from: 'bank', to: myId, amount: 200, note: 'שכר — עבר על מחנה', ts: Date.now() });
      broadcast(myCode, { type: 'update', game: sanitize(game) });
    }
  });

  ws.on('close', () => {
    if (myCode && games[myCode]) {
      games[myCode].clients.delete(ws);
    }
  });
});

function sanitize(game) {
  return { code: game.code, started: game.started, players: game.players, transactions: game.transactions };
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Monopoly Bank running on port', PORT));
