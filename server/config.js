const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const SECRETS_FILE = path.join(DATA_DIR, '.secrets.json');

function loadOrCreateSecrets() {
  if (process.env.SESSION_SECRET && process.env.ENCRYPTION_KEY) {
    return {
      sessionSecret: process.env.SESSION_SECRET,
      encryptionKey: crypto.createHash('sha256').update(process.env.ENCRYPTION_KEY).digest('hex'),
    };
  }
  try {
    if (fs.existsSync(SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
      if (parsed.sessionSecret && parsed.encryptionKey) {
        return {
          sessionSecret: process.env.SESSION_SECRET || parsed.sessionSecret,
          encryptionKey: process.env.ENCRYPTION_KEY
            ? crypto.createHash('sha256').update(process.env.ENCRYPTION_KEY).digest('hex')
            : parsed.encryptionKey,
        };
      }
    }
  } catch {
    // Regenerate below
  }
  const generated = {
    sessionSecret: crypto.randomBytes(48).toString('hex'),
    encryptionKey: crypto.randomBytes(32).toString('hex'),
  };
  fs.writeFileSync(SECRETS_FILE, JSON.stringify(generated, null, 2), { mode: 0o600 });
  return {
    sessionSecret: process.env.SESSION_SECRET || generated.sessionSecret,
    encryptionKey: process.env.ENCRYPTION_KEY
      ? crypto.createHash('sha256').update(process.env.ENCRYPTION_KEY).digest('hex')
      : generated.encryptionKey,
  };
}

const secrets = loadOrCreateSecrets();

module.exports = {
  PORT: Number(process.env.PORT || 3001),
  NODE_ENV: process.env.NODE_ENV || 'development',
  IS_PROD: process.env.NODE_ENV === 'production',
  DATA_DIR,
  DB_PATH: process.env.DB_PATH || path.join(DATA_DIR, 'chess-matrouh.db'),
  SESSION_SECRET: secrets.sessionSecret,
  ENCRYPTION_KEY: Buffer.from(secrets.encryptionKey, 'hex'),
  HOST_SETUP_CODE: process.env.HOST_SETUP_CODE || '',
  ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN || '',
  STOCKFISH_DEPTH: Number(process.env.STOCKFISH_DEPTH || 14),
  STOCKFISH_MOVETIME_MS: Number(process.env.STOCKFISH_MOVETIME_MS || 700),
  PUBLIC_URL: process.env.PUBLIC_URL || '',
};
