const { DatabaseSync } = require('node:sqlite');
const { Chess } = require('chess.js');
const config = require('./config');

const db = new DatabaseSync(config.DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA synchronous = NORMAL;');

db.exec(`
  CREATE TABLE IF NOT EXISTS hosts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shared_credentials (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_encrypted TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS game_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    fen TEXT NOT NULL,
    moves_json TEXT NOT NULL,
    board_theme TEXT NOT NULL DEFAULT 'lichess',
    orientation TEXT NOT NULL DEFAULT 'w',
    white_name TEXT NOT NULL DEFAULT 'White',
    black_name TEXT NOT NULL DEFAULT 'Black',
    white_photo TEXT NOT NULL DEFAULT '',
    black_photo TEXT NOT NULL DEFAULT '',
    event_title TEXT NOT NULL DEFAULT 'Live Broadcast',
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_name TEXT NOT NULL,
    sender_role TEXT NOT NULL CHECK (sender_role IN ('host', 'viewer')),
    viewer_session_id TEXT,
    text TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS blocked_participants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    viewer_session_id TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    reason TEXT DEFAULT '',
    blocked_at TEXT NOT NULL
  );
`);

// Migrate existing databases to add white_photo / black_photo columns if missing
try {
  const cols = db.prepare('PRAGMA table_info(game_state)').all().map((c) => c.name);
  if (!cols.includes('white_photo')) {
    db.exec("ALTER TABLE game_state ADD COLUMN white_photo TEXT NOT NULL DEFAULT '';");
  }
  if (!cols.includes('black_photo')) {
    db.exec("ALTER TABLE game_state ADD COLUMN black_photo TEXT NOT NULL DEFAULT '';");
  }
} catch {
  // ignore migration errors
}

// Ensure initial game_state row exists
const existingGame = db.prepare('SELECT id FROM game_state WHERE id = 1').get();
if (!existingGame) {
  const startFen = new Chess().fen();
  db.prepare(`
    INSERT INTO game_state (
      id, fen, moves_json, board_theme, orientation,
      white_name, black_name, white_photo, black_photo,
      event_title, version, updated_at
    )
    VALUES (1, ?, '[]', 'lichess', 'w', 'White', 'Black', '', '', 'Live Broadcast', 1, ?)
  `).run(startFen, new Date().toISOString());
}

module.exports = db;
