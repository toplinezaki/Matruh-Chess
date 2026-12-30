const { Chess } = require('chess.js');
const db = require('./db');

const START_FEN = new Chess().fen();
const MAX_PHOTO_DATA_URL_LEN = 120 * 1024; // ~120 KB cap for compressed JPEG avatar

function sanitizePhoto(val) {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return null;
  }
  if (trimmed.length > MAX_PHOTO_DATA_URL_LEN) {
    return null;
  }
  return trimmed;
}

function computeStatus(chess) {
  if (chess.isCheckmate()) {
    return {
      status: 'checkmate',
      winner: chess.turn() === 'w' ? 'b' : 'w',
      isCheck: true,
    };
  }
  if (chess.isStalemate()) {
    return { status: 'stalemate', winner: null, isCheck: false };
  }
  if (chess.isThreefoldRepetition()) {
    return { status: 'threefold', winner: null, isCheck: false };
  }
  if (chess.isInsufficientMaterial()) {
    return { status: 'insufficient', winner: null, isCheck: false };
  }
  if (chess.isDraw()) {
    return { status: 'draw', winner: null, isCheck: false };
  }
  const inCheck = chess.isCheck();
  return { status: inCheck ? 'check' : 'active', winner: null, isCheck: inCheck };
}

class GameManager {
  constructor() {
    this.loadFromDb();
  }

  loadFromDb() {
    const row = db.prepare('SELECT * FROM game_state WHERE id = 1').get();
    if (!row) {
      this.chess = new Chess();
      this.moves = [];
      this.boardTheme = 'lichess';
      this.orientation = 'w';
      this.whiteName = 'White';
      this.blackName = 'Black';
      this.whitePhoto = '';
      this.blackPhoto = '';
      this.eventTitle = 'Live Broadcast';
      this.version = 1;
      this.updatedAt = new Date().toISOString();
      this.saveToDb();
      return;
    }

    try {
      this.moves = JSON.parse(row.moves_json || '[]');
    } catch {
      this.moves = [];
    }

    this.chess = new Chess();
    try {
      if (this.moves.length > 0) {
        for (const m of this.moves) {
          const applied = this.chess.move(m.san);
          if (!applied) throw new Error('Move replay failed');
        }
      } else if (row.fen && row.fen !== START_FEN) {
        this.chess.load(row.fen);
      }
    } catch {
      this.chess = new Chess();
      if (row.fen) {
        try {
          this.chess.load(row.fen);
        } catch {
          this.chess = new Chess();
        }
      }
      this.moves = [];
    }

    this.boardTheme = row.board_theme === 'chesscom' ? 'chesscom' : 'lichess';
    this.orientation = row.orientation === 'b' ? 'b' : 'w';
    this.whiteName = row.white_name || 'White';
    this.blackName = row.black_name || 'Black';
    this.whitePhoto = row.white_photo || '';
    this.blackPhoto = row.black_photo || '';
    this.eventTitle = row.event_title || 'Live Broadcast';
    this.version = Number(row.version || 1);
    this.updatedAt = row.updated_at || new Date().toISOString();
  }

  saveToDb() {
    this.updatedAt = new Date().toISOString();
    db.prepare(`
      UPDATE game_state
      SET fen = ?, moves_json = ?, board_theme = ?, orientation = ?,
          white_name = ?, black_name = ?, white_photo = ?, black_photo = ?,
          event_title = ?, version = ?, updated_at = ?
      WHERE id = 1
    `).run(
      this.chess.fen(),
      JSON.stringify(this.moves),
      this.boardTheme,
      this.orientation,
      this.whiteName,
      this.blackName,
      this.whitePhoto,
      this.blackPhoto,
      this.eventTitle,
      this.version,
      this.updatedAt
    );
  }

  buildPgn() {
    const statusInfo = computeStatus(this.chess);
    const result =
      statusInfo.status === 'checkmate'
        ? statusInfo.winner === 'w'
          ? '1-0'
          : '0-1'
        : ['stalemate', 'draw', 'threefold', 'insufficient'].includes(statusInfo.status)
          ? '1/2-1/2'
          : '*';

    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
    const headers = [
      `[Event "${this.eventTitle.replace(/"/g, "'")}"]`,
      `[Site "Matruh-Chess"]`,
      `[Date "${today}"]`,
      `[White "${this.whiteName.replace(/"/g, "'")}"]`,
      `[Black "${this.blackName.replace(/"/g, "'")}"]`,
      `[Result "${result}"]`,
    ];

    const moveParts = [];
    for (let i = 0; i < this.moves.length; i += 2) {
      const moveNum = Math.floor(i / 2) + 1;
      const wMove = this.moves[i].san;
      const bMove = this.moves[i + 1]?.san;
      moveParts.push(bMove ? `${moveNum}. ${wMove} ${bMove}` : `${moveNum}. ${wMove}`);
    }

    const body = moveParts.length > 0 ? `${moveParts.join(' ')} ${result}` : result;
    return `${headers.join('\n')}\n\n${body}`;
  }

  getState() {
    const statusInfo = computeStatus(this.chess);
    const lastMove = this.moves.length > 0 ? this.moves[this.moves.length - 1] : null;
    return {
      fen: this.chess.fen(),
      pgn: this.buildPgn(),
      turn: this.chess.turn(),
      moves: this.moves,
      lastMove: lastMove ? { from: lastMove.from, to: lastMove.to, san: lastMove.san } : null,
      status: statusInfo.status,
      winner: statusInfo.winner,
      isCheck: statusInfo.isCheck,
      boardTheme: this.boardTheme,
      orientation: this.orientation,
      whiteName: this.whiteName,
      blackName: this.blackName,
      whitePhoto: this.whitePhoto,
      blackPhoto: this.blackPhoto,
      eventTitle: this.eventTitle,
      version: this.version,
      updatedAt: this.updatedAt,
    };
  }

  makeMove({ from, to, promotion, expectedVersion }) {
    if (typeof expectedVersion === 'number' && expectedVersion !== this.version) {
      return {
        ok: false,
        error: 'Game state has changed. Board synced to latest position.',
        stale: true,
        state: this.getState(),
      };
    }

    if (!from || !to) {
      return { ok: false, error: 'Missing move coordinates.' };
    }

    let result;
    try {
      result = this.chess.move({
        from: String(from).toLowerCase(),
        to: String(to).toLowerCase(),
        promotion: promotion ? String(promotion).toLowerCase() : undefined,
      });
    } catch {
      return { ok: false, error: 'Illegal move.' };
    }

    if (!result) {
      return { ok: false, error: 'Illegal move.' };
    }

    const ply = this.moves.length + 1;
    const moveRecord = {
      ply,
      moveNumber: Math.ceil(ply / 2),
      san: result.san,
      from: result.from,
      to: result.to,
      color: result.color,
      piece: result.piece,
      captured: result.captured || null,
      promotion: result.promotion || null,
      fenAfter: this.chess.fen(),
      timestamp: new Date().toISOString(),
    };

    this.moves.push(moveRecord);
    this.version += 1;
    this.saveToDb();

    return { ok: true, move: moveRecord, state: this.getState() };
  }

  undoMove() {
    if (this.moves.length === 0) {
      return { ok: false, error: 'No moves to undo.' };
    }
    const undone = this.chess.undo();
    if (!undone) {
      return { ok: false, error: 'Unable to undo move.' };
    }
    this.moves.pop();
    this.version += 1;
    this.saveToDb();
    return { ok: true, state: this.getState() };
  }

  resetBoard() {
    this.chess = new Chess();
    this.moves = [];
    this.version += 1;
    this.saveToDb();
    return { ok: true, state: this.getState() };
  }

  newGame(options = {}) {
    this.chess = new Chess();
    this.moves = [];
    if (typeof options.whiteName === 'string' && options.whiteName.trim()) {
      this.whiteName = options.whiteName.trim().slice(0, 48);
    }
    if (typeof options.blackName === 'string' && options.blackName.trim()) {
      this.blackName = options.blackName.trim().slice(0, 48);
    }
    if (typeof options.eventTitle === 'string' && options.eventTitle.trim()) {
      this.eventTitle = options.eventTitle.trim().slice(0, 80);
    }
    this.version += 1;
    this.saveToDb();
    return { ok: true, state: this.getState() };
  }

  setTheme(theme) {
    if (theme !== 'lichess' && theme !== 'chesscom') {
      return { ok: false, error: 'Invalid theme. Use "lichess" or "chesscom".' };
    }
    if (this.boardTheme === theme) {
      return { ok: true, state: this.getState() };
    }
    this.boardTheme = theme;
    this.version += 1;
    this.saveToDb();
    return { ok: true, state: this.getState() };
  }

  setOrientation(orientation) {
    const next = orientation === 'b' ? 'b' : orientation === 'w' ? 'w' : this.orientation === 'w' ? 'b' : 'w';
    this.orientation = next;
    this.version += 1;
    this.saveToDb();
    return { ok: true, state: this.getState() };
  }

  setPlayerPhoto(color, dataUrl) {
    if (color !== 'w' && color !== 'b') {
      return { ok: false, error: 'Invalid player color.' };
    }
    const clean = sanitizePhoto(dataUrl);
    if (clean === null) {
      return { ok: false, error: 'Invalid image format or image too large.' };
    }
    if (color === 'w') {
      this.whitePhoto = clean;
    } else {
      this.blackPhoto = clean;
    }
    this.version += 1;
    this.saveToDb();
    return { ok: true, state: this.getState() };
  }

  updateSettings({ whiteName, blackName, eventTitle }) {
    if (typeof whiteName === 'string') {
      this.whiteName = whiteName.trim().slice(0, 48) || 'White';
    }
    if (typeof blackName === 'string') {
      this.blackName = blackName.trim().slice(0, 48) || 'Black';
    }
    if (typeof eventTitle === 'string') {
      this.eventTitle = eventTitle.trim().slice(0, 80) || 'Live Broadcast';
    }
    this.version += 1;
    this.saveToDb();
    return { ok: true, state: this.getState() };
  }
}

module.exports = GameManager;
