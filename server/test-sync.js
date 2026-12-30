/**
 * Chess Matrouh - Automated End-to-End Multi-Viewer Sync & Security Test
 * Run against a fresh temporary DB:
 *   DB_PATH=./data/test-sync.db PORT=3099 node server/test-sync.js
 */
const assert = require('assert');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { io } = require('socket.io-client');

const PORT = 3099;
const BASE = `http://localhost:${PORT}`;
const TEST_DB = path.join(__dirname, '..', 'data', 'test-sync.db');

function cleanupDb() {
  for (const suffix of ['', '-wal', '-shm']) {
    const f = TEST_DB + suffix;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}

async function waitForHealth(timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server did not start in time');
}

async function jsonPost(url, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${BASE}${url}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = await r.json();
  return { status: r.status, data };
}

async function jsonGet(url, token) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(`${BASE}${url}`, { headers });
  const data = await r.json();
  return { status: r.status, data };
}

function connectSocket(token, displayName) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, {
      transports: ['websocket'],
      auth: { token, displayName },
      reconnection: false,
    });
    const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function emitAck(socket, event, payload = {}) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (ack) => resolve(ack));
  });
}

function waitForEvent(socket, event, predicate = () => true, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timeout waiting for event "${event}"`));
    }, timeoutMs);
    const handler = (data) => {
      if (predicate(data)) {
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(data);
      }
    };
    socket.on(event, handler);
  });
}

async function run() {
  cleanupDb();
  const serverProc = spawn(process.execPath, [path.join(__dirname, 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: TEST_DB, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProc.stderr.on('data', (d) => process.stderr.write(d));

  let hostSock, viewer1, viewer2;
  try {
    await waitForHealth();
    console.log('1. Server health check OK');

    // 2. Register host
    const reg = await jsonPost('/api/auth/host/register', {
      email: 'zaki@example.com',
      password: 'StrongPassword123',
      displayName: 'Mohamed Zaki',
    });
    assert.strictEqual(reg.status, 201, `Host register failed: ${JSON.stringify(reg.data)}`);
    const hostToken = reg.data.token;
    console.log('2. Host registered OK');

    // 3. Verify auto-generated shared viewer credentials
    const credsRes = await jsonGet('/api/host/shared-credentials', hostToken);
    assert.strictEqual(credsRes.status, 200);
    assert.ok(credsRes.data.credentials.username, 'Username missing');
    assert.ok(credsRes.data.credentials.password, 'Password missing');
    const { username, password } = credsRes.data.credentials;
    console.log(`3. Shared viewer credentials generated OK (${username})`);

    // 4. Two different viewers log in using the SAME shared credentials
    const v1Login = await jsonPost('/api/auth/viewer/login', {
      username,
      password,
      viewerSessionId: 'vs_test_viewer_one_1234',
    });
    const v2Login = await jsonPost('/api/auth/viewer/login', {
      username,
      password,
      viewerSessionId: 'vs_test_viewer_two_5678',
    });
    assert.strictEqual(v1Login.status, 200);
    assert.strictEqual(v2Login.status, 200);
    console.log('4. Multiple viewers authenticated with shared account OK');

    // 5. Connect Host + Viewer 1 + Viewer 2 over WebSockets
    hostSock = await connectSocket(hostToken, 'Mohamed Zaki');
    viewer1 = await connectSocket(v1Login.data.token, 'Ahmed');
    viewer2 = await connectSocket(v2Login.data.token, 'Sara');
    await Promise.all([
      emitAck(viewer1, 'set_display_name', { displayName: 'Ahmed' }),
      emitAck(viewer2, 'set_display_name', { displayName: 'Sara' }),
    ]);
    console.log('5. Host & 2 Viewers connected via WebSockets OK');

    // 6. Verify viewers CANNOT move pieces or change theme or delete chat
    const vMoveAttempt = await emitAck(viewer1, 'game:move', { from: 'e2', to: 'e4' });
    assert.strictEqual(vMoveAttempt.ok, false, 'Viewer must NOT be able to move pieces!');
    const vThemeAttempt = await emitAck(viewer1, 'game:theme', { theme: 'chesscom' });
    assert.strictEqual(vThemeAttempt.ok, false, 'Viewer must NOT be able to change theme!');
    const vResetAttempt = await emitAck(viewer2, 'game:reset');
    assert.strictEqual(vResetAttempt.ok, false, 'Viewer must NOT be able to reset board!');
    console.log('6. Server-side viewer permission enforcement OK');

    // 7. Host plays e4; both viewers receive it immediately
    const v1MovePromise = waitForEvent(viewer1, 'game:state', (g) => g.moves.length === 1);
    const v2MovePromise = waitForEvent(viewer2, 'game:state', (g) => g.moves.length === 1);
    const hMove = await emitAck(hostSock, 'game:move', { from: 'e2', to: 'e4' });
    assert.strictEqual(hMove.ok, true, 'Host move e4 failed');
    const [g1, g2] = await Promise.all([v1MovePromise, v2MovePromise]);
    assert.strictEqual(g1.moves[0].san, 'e4');
    assert.strictEqual(g2.moves[0].san, 'e4');
    console.log('7. Real-time move broadcast (e4) to all viewers OK');

    // 8. Theme switch preserves exact board position
    const v1ThemePromise = waitForEvent(viewer1, 'game:state', (g) => g.boardTheme === 'chesscom');
    const tAck = await emitAck(hostSock, 'game:theme', { theme: 'chesscom' });
    assert.strictEqual(tAck.ok, true);
    const themedState = await v1ThemePromise;
    assert.strictEqual(themedState.moves.length, 1, 'Theme switch must NOT lose moves');
    console.log('8. Theme switch (lichess -> chesscom) preserved game position OK');

    // 9. Stockfish analysis arrives with evaluation & best moves
    const analysis = await waitForEvent(
      viewer1,
      'analysis',
      (a) => Array.isArray(a.bestMoves) && a.bestMoves.length > 0 && a.depth >= 1,
      10000
    );
    console.log(
      `9. Stockfish analysis OK: eval=${analysis.displayScore}, depth=${analysis.depth}, top=${analysis.bestMoves
        .map((m) => m.san)
        .join(', ')}`
    );

    // 10. Real-time chat with distinct display names
    const v2ChatPromise = waitForEvent(viewer2, 'chat:message', (m) => m.senderName === 'Ahmed');
    const v1Send = await emitAck(viewer1, 'chat:send', { text: 'Great opening!' });
    assert.strictEqual(v1Send.ok, true);
    const receivedChat = await v2ChatPromise;
    assert.strictEqual(receivedChat.senderName, 'Ahmed');
    assert.strictEqual(receivedChat.text, 'Great opening!');

    const v1ChatPromise = waitForEvent(viewer1, 'chat:message', (m) => m.senderName === 'Sara');
    const v2Send = await emitAck(viewer2, 'chat:send', { text: 'e4 is classic!' });
    assert.strictEqual(v2Send.ok, true);
    const receivedChat2 = await v1ChatPromise;
    assert.strictEqual(receivedChat2.senderName, 'Sara');
    console.log('10. Real-time chat with individual display names OK');

    // 11. Host deletes a message and verifies sync
    const v2DelPromise = waitForEvent(viewer2, 'chat:deleted', (d) => d.id === receivedChat.id);
    const delAck = await emitAck(hostSock, 'chat:delete', { id: receivedChat.id });
    assert.strictEqual(delAck.ok, true);
    await v2DelPromise;
    console.log('11. Host chat moderation (delete message) OK');

    // 12. Reconnection restores latest position & chat
    viewer1.disconnect();
    const hMove2 = await emitAck(hostSock, 'game:move', { from: 'e7', to: 'e5' });
    assert.strictEqual(hMove2.ok, true);
    viewer1 = await connectSocket(v1Login.data.token, 'Ahmed');
    const synced = await waitForEvent(viewer1, 'sync_state');
    assert.strictEqual(synced.game.moves.length, 2, 'Reconnect must restore latest 2 moves');
    assert.strictEqual(synced.game.moves[1].san, 'e5');
    console.log('12. Reconnect state restoration OK');

    // 13. Host undo works
    const v2UndoPromise = waitForEvent(viewer2, 'game:state', (g) => g.moves.length === 1);
    const undoAck = await emitAck(hostSock, 'game:undo');
    assert.strictEqual(undoAck.ok, true);
    await v2UndoPromise;
    console.log('13. Host undo synced to viewers OK');

    // 14. Player names, camera photo, and PGN sync
    const v2SettingsPromise = waitForEvent(
      viewer2,
      'game:state',
      (g) => g.whiteName === 'Mohamed Zaki' && g.blackName === 'Karim'
    );
    const setAck = await emitAck(hostSock, 'game:settings', {
      whiteName: 'Mohamed Zaki',
      blackName: 'Karim',
      eventTitle: 'Matruh Open',
    });
    assert.strictEqual(setAck.ok, true);
    const setState = await v2SettingsPromise;
    assert.ok(setState.pgn.includes('[White "Mohamed Zaki"]'));
    assert.ok(setState.pgn.includes('[Black "Karim"]'));
    assert.ok(setState.pgn.includes('[Site "Matruh-Chess"]'));
    assert.ok(setState.pgn.includes('1. e4'));

    const tinyPhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
    const v2PhotoPromise = waitForEvent(viewer2, 'game:state', (g) => g.whitePhoto === tinyPhoto);
    const photoAck = await emitAck(hostSock, 'game:player_photo', { color: 'w', photo: tinyPhoto });
    assert.strictEqual(photoAck.ok, true);
    await v2PhotoPromise;
    console.log('14. Player names, camera photo sync & PGN generation OK');

    console.log('\nALL 14 CHECKS PASSED!');
  } finally {
    hostSock?.disconnect();
    viewer1?.disconnect();
    viewer2?.disconnect();
    serverProc.kill();
    await new Promise((r) => setTimeout(r, 300));
    cleanupDb();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
