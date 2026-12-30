const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');

const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const GameManager = require('./game');
const { ChatManager, sanitizeDisplayName } = require('./chat');
const StockfishService = require('./stockfish');

const app = express();
const server = http.createServer(app);

// Trust proxy when running behind reverse proxy (Nginx / Railway / Render / Fly.io)
if (config.IS_PROD) {
  app.set('trust proxy', 1);
}

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

const io = new Server(server, {
  cors: config.ALLOWED_ORIGIN
    ? { origin: config.ALLOWED_ORIGIN, credentials: true }
    : { origin: true, credentials: true },
  pingInterval: 15000,
  pingTimeout: 10000,
  transports: ['websocket', 'polling'],
});

const game = new GameManager();
const chat = new ChatManager();
const stockfish = new StockfishService();

// Rate limiting for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again shortly.' },
});

// Track connected clients accurately (multi-tab aware)
const connectedSockets = new Map(); // socketId -> { role, name, viewerSessionId }

function getSharedCredentialsRow() {
  return db.prepare('SELECT * FROM shared_credentials WHERE id = 1').get();
}

function getSharedCredentialsForHost() {
  const row = getSharedCredentialsRow();
  if (!row) return null;
  return {
    username: row.username,
    password: auth.decryptText(row.password_encrypted),
    version: row.version,
    updatedAt: row.updated_at,
  };
}

function saveSharedCredentials(username, password) {
  const cleanUser = String(username || '').trim().slice(0, 48);
  const cleanPass = String(password || '').trim().slice(0, 64);
  if (!cleanUser || cleanUser.length < 3) {
    return { ok: false, error: 'Username must be at least 3 characters.' };
  }
  if (!cleanPass || cleanPass.length < 4) {
    return { ok: false, error: 'Password must be at least 4 characters.' };
  }

  const existing = getSharedCredentialsRow();
  const nextVersion = existing ? Number(existing.version) + 1 : 1;
  const now = new Date().toISOString();
  const hash = auth.hashPassword(cleanPass);
  const encrypted = auth.encryptText(cleanPass);

  if (existing) {
    db.prepare(`
      UPDATE shared_credentials
      SET username = ?, password_hash = ?, password_encrypted = ?, version = ?, updated_at = ?
      WHERE id = 1
    `).run(cleanUser, hash, encrypted, nextVersion, now);
  } else {
    db.prepare(`
      INSERT INTO shared_credentials (id, username, password_hash, password_encrypted, version, updated_at)
      VALUES (1, ?, ?, ?, ?, ?)
    `).run(cleanUser, hash, encrypted, nextVersion, now);
  }

  return {
    ok: true,
    credentials: {
      username: cleanUser,
      password: cleanPass,
      version: nextVersion,
      updatedAt: now,
    },
  };
}

function getViewerStats() {
  let viewerCount = 0;
  let hostOnline = false;
  const uniqueViewers = new Map();

  for (const info of connectedSockets.values()) {
    if (info.role === 'host') {
      hostOnline = true;
    } else {
      viewerCount += 1;
      const key = info.viewerSessionId || info.socketId;
      uniqueViewers.set(key, {
        viewerSessionId: key,
        displayName: info.name || 'Viewer',
      });
    }
  }

  return {
    viewerCount: uniqueViewers.size || viewerCount,
    connectionsCount: viewerCount,
    hostOnline,
    activeViewers: Array.from(uniqueViewers.values()),
  };
}

function broadcastPresence() {
  io.emit('presence', getViewerStats());
}

function validateSessionPayload(payload) {
  if (!payload || !payload.role) return null;
  if (payload.role === 'host') {
    const host = db
      .prepare('SELECT id, email, display_name FROM hosts WHERE id = ?')
      .get(payload.userId);
    if (!host) return null;
    return {
      role: 'host',
      userId: host.id,
      email: host.email,
      displayName: host.display_name,
    };
  }
  if (payload.role === 'viewer') {
    const creds = getSharedCredentialsRow();
    if (!creds || Number(payload.credVersion) !== Number(creds.version)) {
      return null;
    }
    return {
      role: 'viewer',
      viewerSessionId: payload.viewerSessionId,
      credVersion: creds.version,
      displayName: payload.displayName || '',
      blocked: chat.isBlocked(payload.viewerSessionId),
    };
  }
  return null;
}

function requireAuth(req, res, next) {
  const token = auth.extractTokenFromReq(req);
  const decoded = auth.verifyToken(token);
  const session = validateSessionPayload(decoded);
  if (!session) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  req.session = session;
  next();
}

function requireHost(req, res, next) {
  requireAuth(req, res, () => {
    if (req.session.role !== 'host') {
      return res.status(403).json({ error: 'Host permissions required.' });
    }
    next();
  });
}

// Broadcast Stockfish updates to all connected clients
stockfish.on('analysis', (analysis) => {
  io.emit('analysis', analysis);
});

// Trigger initial analysis of current board position
stockfish.analyze(game.getState().fen);

// ---------------- REST API ----------------

app.get('/api/health', (req, res) => {
  res.json({ ok: true, app: 'Chess Matrouh', time: new Date().toISOString() });
});

app.get('/api/auth/me', (req, res) => {
  const hostCountRow = db.prepare('SELECT COUNT(*) as cnt FROM hosts').get();
  const hasHost = Number(hostCountRow.cnt) > 0;
  const creds = getSharedCredentialsRow();

  const token = auth.extractTokenFromReq(req);
  const decoded = auth.verifyToken(token);
  const session = validateSessionPayload(decoded);

  res.json({
    authenticated: Boolean(session),
    user: session,
    hasHost,
    hasSharedViewerAccount: Boolean(creds),
    requireHostSetupCode: hasHost && Boolean(config.HOST_SETUP_CODE),
  });
});

// Host registration (first host allowed directly; subsequent hosts respect HOST_SETUP_CODE if set)
app.post('/api/auth/host/register', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const displayName = sanitizeDisplayName(req.body?.displayName) || 'Host';
  const setupCode = String(req.body?.setupCode || '').trim();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const hostCountRow = db.prepare('SELECT COUNT(*) as cnt FROM hosts').get();
  const hasHost = Number(hostCountRow.cnt) > 0;

  if (hasHost) {
    if (config.HOST_SETUP_CODE && setupCode !== config.HOST_SETUP_CODE) {
      return res.status(403).json({ error: 'Invalid host setup code.' });
    }
    if (!config.HOST_SETUP_CODE) {
      return res.status(403).json({ error: 'A host account already exists. Please log in.' });
    }
  }

  const existing = db.prepare('SELECT id FROM hosts WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const passwordHash = auth.hashPassword(password);
  const now = new Date().toISOString();
  const result = db
    .prepare('INSERT INTO hosts (email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)')
    .run(email, displayName, passwordHash, now);

  const userId = Number(result.lastInsertRowid);

  // Auto-generate initial shared viewer credentials if none exist yet
  if (!getSharedCredentialsRow()) {
    const generated = auth.generateSharedCredentials();
    saveSharedCredentials(generated.username, generated.password);
  }

  const token = auth.signToken({ role: 'host', userId });
  auth.setAuthCookie(res, token);

  res.status(201).json({
    ok: true,
    token,
    user: { role: 'host', userId, email, displayName },
  });
});

app.post('/api/auth/host/login', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const host = db.prepare('SELECT * FROM hosts WHERE email = ?').get(email);
  if (!host || !auth.verifyPassword(password, host.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const token = auth.signToken({ role: 'host', userId: host.id });
  auth.setAuthCookie(res, token);

  res.json({
    ok: true,
    token,
    user: {
      role: 'host',
      userId: host.id,
      email: host.email,
      displayName: host.display_name,
    },
  });
});

app.post('/api/auth/viewer/login', authLimiter, (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const existingSessionId = String(req.body?.viewerSessionId || '').trim();

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  const creds = getSharedCredentialsRow();
  if (!creds) {
    return res.status(400).json({ error: 'The host has not set up viewer access yet.' });
  }

  const usernameMatches = username.toLowerCase() === String(creds.username).toLowerCase();
  const passwordMatches = auth.verifyPassword(password, creds.password_hash);

  if (!usernameMatches || !passwordMatches) {
    return res.status(401).json({ error: 'Invalid viewer username or password.' });
  }

  const viewerSessionId =
    existingSessionId && /^[a-zA-Z0-9_-]{8,64}$/.test(existingSessionId)
      ? existingSessionId
      : crypto.randomUUID();

  const token = auth.signToken({
    role: 'viewer',
    viewerSessionId,
    credVersion: creds.version,
  });
  auth.setAuthCookie(res, token);

  res.json({
    ok: true,
    token,
    user: {
      role: 'viewer',
      viewerSessionId,
      credVersion: creds.version,
      blocked: chat.isBlocked(viewerSessionId),
    },
  });
});

app.post('/api/auth/logout', (req, res) => {
  auth.clearAuthCookie(res);
  res.json({ ok: true });
});

// Initial bootstrap state for authenticated clients
app.get('/api/state', requireAuth, (req, res) => {
  res.json({
    game: game.getState(),
    analysis: stockfish.getLatest(),
    messages: chat.getRecentMessages(150),
    presence: getViewerStats(),
    user: req.session,
  });
});

// Host-only: Shared viewer credentials management
app.get('/api/host/shared-credentials', requireHost, (req, res) => {
  res.json({
    credentials: getSharedCredentialsForHost(),
    publicUrl: config.PUBLIC_URL || `${req.protocol}://${req.get('host')}`,
  });
});

app.post('/api/host/shared-credentials/generate', requireHost, (req, res) => {
  const generated = auth.generateSharedCredentials();
  const saved = saveSharedCredentials(generated.username, generated.password);
  if (!saved.ok) return res.status(400).json({ error: saved.error });

  // Disconnect viewers using old credentials so the new password takes effect immediately
  for (const [socketId, info] of connectedSockets.entries()) {
    if (info.role === 'viewer') {
      const sock = io.sockets.sockets.get(socketId);
      if (sock) {
        sock.emit('credentials_rotated', {
          message: 'The host updated the shared viewer login. Please sign in again.',
        });
        sock.disconnect(true);
      }
    }
  }

  res.json({
    ok: true,
    credentials: saved.credentials,
    publicUrl: config.PUBLIC_URL || `${req.protocol}://${req.get('host')}`,
  });
});

app.put('/api/host/shared-credentials', requireHost, (req, res) => {
  const saved = saveSharedCredentials(req.body?.username, req.body?.password);
  if (!saved.ok) return res.status(400).json({ error: saved.error });

  for (const [socketId, info] of connectedSockets.entries()) {
    if (info.role === 'viewer') {
      const sock = io.sockets.sockets.get(socketId);
      if (sock) {
        sock.emit('credentials_rotated', {
          message: 'The host updated the shared viewer login. Please sign in again.',
        });
        sock.disconnect(true);
      }
    }
  }

  res.json({
    ok: true,
    credentials: saved.credentials,
    publicUrl: config.PUBLIC_URL || `${req.protocol}://${req.get('host')}`,
  });
});

// Host-only moderation list
app.get('/api/host/blocked', requireHost, (req, res) => {
  res.json({ blocked: chat.getBlockedList() });
});

// ---------------- SOCKET.IO REAL-TIME HUB ----------------

io.use((socket, next) => {
  const cookies = auth.parseCookies(socket.handshake.headers.cookie);
  const token =
    socket.handshake.auth?.token ||
    cookies[auth.COOKIE_NAME] ||
    (socket.handshake.headers.authorization?.startsWith('Bearer ')
      ? socket.handshake.headers.authorization.slice(7).trim()
      : null);

  const decoded = auth.verifyToken(token);
  const session = validateSessionPayload(decoded);
  if (!session) {
    return next(new Error('Unauthorized'));
  }

  socket.data.role = session.role;
  socket.data.userId = session.userId || null;
  socket.data.viewerSessionId = session.viewerSessionId || null;
  socket.data.displayName =
    session.role === 'host'
      ? session.displayName
      : sanitizeDisplayName(socket.handshake.auth?.displayName) || '';
  next();
});

io.on('connection', (socket) => {
  connectedSockets.set(socket.id, {
    socketId: socket.id,
    role: socket.data.role,
    name: socket.data.displayName || (socket.data.role === 'host' ? 'Host' : 'Viewer'),
    viewerSessionId: socket.data.viewerSessionId,
  });

  // Immediately send full authoritative state so reconnecting clients restore seamlessly
  socket.emit('sync_state', {
    game: game.getState(),
    analysis: stockfish.getLatest(),
    messages: chat.getRecentMessages(150),
    presence: getViewerStats(),
    blocked: socket.data.role === 'viewer' ? chat.isBlocked(socket.data.viewerSessionId) : false,
  });

  broadcastPresence();

  // Explicit resync request (useful after temporary offline periods)
  socket.on('request_sync', () => {
    socket.emit('sync_state', {
      game: game.getState(),
      analysis: stockfish.getLatest(),
      messages: chat.getRecentMessages(150),
      presence: getViewerStats(),
      blocked: socket.data.role === 'viewer' ? chat.isBlocked(socket.data.viewerSessionId) : false,
    });
  });

  // Viewer sets/updates display name for their session
  socket.on('set_display_name', (payload, ack) => {
    if (socket.data.role !== 'viewer') {
      if (typeof ack === 'function') ack({ ok: true });
      return;
    }
    const clean = sanitizeDisplayName(payload?.displayName);
    if (!clean || clean.length < 2) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Display name must be at least 2 characters.' });
      return;
    }
    socket.data.displayName = clean;
    const entry = connectedSockets.get(socket.id);
    if (entry) {
      entry.name = clean;
      connectedSockets.set(socket.id, entry);
    }
    broadcastPresence();
    if (typeof ack === 'function') ack({ ok: true, displayName: clean });
  });

  // ---- HOST-ONLY GAME CONTROLS (strictly enforced server-side) ----

  socket.on('game:move', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can move pieces.' });
      return;
    }
    const result = game.makeMove({
      from: payload?.from,
      to: payload?.to,
      promotion: payload?.promotion,
      expectedVersion: payload?.expectedVersion,
    });

    if (!result.ok) {
      if (result.stale) {
        socket.emit('game:state', result.state);
      }
      if (typeof ack === 'function') ack(result);
      return;
    }

    // Broadcast move immediately — Stockfish runs asynchronously and never delays broadcast
    io.emit('game:state', result.state);
    if (typeof ack === 'function') ack({ ok: true, version: result.state.version });
    stockfish.analyze(result.state.fen);
  });

  socket.on('game:undo', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can undo moves.' });
      return;
    }
    const result = game.undoMove();
    if (!result.ok) {
      if (typeof ack === 'function') ack(result);
      return;
    }
    io.emit('game:state', result.state);
    if (typeof ack === 'function') ack({ ok: true, state: result.state });
    stockfish.analyze(result.state.fen);
  });

  socket.on('game:reset', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can reset the board.' });
      return;
    }
    const result = game.resetBoard();
    io.emit('game:state', result.state);
    if (typeof ack === 'function') ack({ ok: true, state: result.state });
    stockfish.analyze(result.state.fen);
  });

  socket.on('game:new', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can start a new game.' });
      return;
    }
    const result = game.newGame(payload || {});
    io.emit('game:state', result.state);
    if (typeof ack === 'function') ack({ ok: true, state: result.state });
    stockfish.analyze(result.state.fen);
  });

  socket.on('game:theme', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can change the board theme.' });
      return;
    }
    const result = game.setTheme(payload?.theme);
    if (!result.ok) {
      if (typeof ack === 'function') ack(result);
      return;
    }
    io.emit('game:state', result.state);
    if (typeof ack === 'function') ack({ ok: true, state: result.state });
  });

  socket.on('game:orientation', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can flip the board.' });
      return;
    }
    const result = game.setOrientation(payload?.orientation);
    io.emit('game:state', result.state);
    if (typeof ack === 'function') ack({ ok: true, state: result.state });
  });

  socket.on('game:settings', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can update game settings.' });
      return;
    }
    const result = game.updateSettings(payload || {});
    io.emit('game:state', result.state);
    if (typeof ack === 'function') ack({ ok: true, state: result.state });
  });

  socket.on('game:player_photo', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can update player photos.' });
      return;
    }
    const result = game.setPlayerPhoto(payload?.color, payload?.photo || '');
    if (!result.ok) {
      if (typeof ack === 'function') ack(result);
      return;
    }
    io.emit('game:state', result.state);
    if (typeof ack === 'function') ack({ ok: true, state: result.state });
  });

  // ---- CHAT ----

  socket.on('chat:send', (payload, ack) => {
    const isHost = socket.data.role === 'host';
    const senderName = isHost
      ? socket.data.displayName || 'Host'
      : sanitizeDisplayName(socket.data.displayName || payload?.displayName);

    if (!isHost && !senderName) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Please choose a display name first.' });
      return;
    }

    if (!isHost && !socket.data.displayName) {
      socket.data.displayName = senderName;
    }

    const result = chat.addMessage({
      senderName,
      senderRole: isHost ? 'host' : 'viewer',
      viewerSessionId: socket.data.viewerSessionId,
      text: payload?.text,
    });

    if (!result.ok) {
      if (typeof ack === 'function') ack(result);
      return;
    }

    io.emit('chat:message', result.message);
    if (typeof ack === 'function') ack({ ok: true, message: result.message });
  });

  // ---- HOST-ONLY MODERATION ----

  socket.on('chat:delete', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can delete messages.' });
      return;
    }
    const result = chat.deleteMessage(payload?.id);
    if (!result.ok) {
      if (typeof ack === 'function') ack(result);
      return;
    }
    io.emit('chat:deleted', { id: result.id });
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('chat:clear', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can clear chat.' });
      return;
    }
    chat.clearAllMessages();
    io.emit('chat:cleared');
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('chat:block', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can block participants.' });
      return;
    }
    const result = chat.blockParticipant({
      viewerSessionId: payload?.viewerSessionId,
      displayName: payload?.displayName,
      reason: payload?.reason,
    });
    if (!result.ok) {
      if (typeof ack === 'function') ack(result);
      return;
    }
    // Notify everyone to hide messages from this blocked participant and notify the participant
    io.emit('chat:blocked_participant', {
      viewerSessionId: result.blocked.viewerSessionId,
      blocked: result.blocked,
    });
    for (const [sid, info] of connectedSockets.entries()) {
      if (info.viewerSessionId === result.blocked.viewerSessionId) {
        const target = io.sockets.sockets.get(sid);
        if (target) {
          target.emit('chat:you_are_blocked', {
            message: 'You have been blocked from the chat by the host.',
          });
        }
      }
    }
    if (typeof ack === 'function') ack({ ok: true, blocked: result.blocked });
  });

  socket.on('chat:unblock', (payload, ack) => {
    if (socket.data.role !== 'host') {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can unblock participants.' });
      return;
    }
    const result = chat.unblockParticipant(payload?.viewerSessionId);
    if (!result.ok) {
      if (typeof ack === 'function') ack(result);
      return;
    }
    for (const [sid, info] of connectedSockets.entries()) {
      if (info.viewerSessionId === result.viewerSessionId) {
        const target = io.sockets.sockets.get(sid);
        if (target) {
          target.emit('chat:you_are_unblocked');
        }
      }
    }
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('disconnect', () => {
    connectedSockets.delete(socket.id);
    broadcastPresence();
  });
});

// Serve built React frontend in production (or whenever client/dist exists)
const distDir = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
      return next();
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

server.listen(config.PORT, () => {
  console.log(`Chess Matrouh server running on http://localhost:${config.PORT}`);
});

function handleShutdown() {
  stockfish.shutdown();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', handleShutdown);
process.on('SIGTERM', handleShutdown);
