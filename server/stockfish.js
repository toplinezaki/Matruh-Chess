const path = require('path');
const fs = require('fs');
const { fork } = require('child_process');
const { EventEmitter } = require('events');
const { Chess } = require('chess.js');
const config = require('./config');

function cpToWhitePercent(scoreCp, mate) {
  if (typeof mate === 'number' && mate !== 0) {
    return mate > 0 ? 100 : 0;
  }
  if (typeof scoreCp !== 'number') return 50;
  const winChance = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * scoreCp)) - 1);
  return Math.max(2, Math.min(98, Math.round(winChance * 10) / 10));
}

function formatScore(scoreCp, mate) {
  if (typeof mate === 'number') {
    if (mate === 0) return '0.00';
    return mate > 0 ? `M${mate}` : `-M${Math.abs(mate)}`;
  }
  if (typeof scoreCp !== 'number' || scoreCp === 0) return '0.00';
  const pawns = scoreCp / 100;
  const fixed = Math.abs(pawns) >= 10 ? pawns.toFixed(1) : pawns.toFixed(2);
  if (Number(fixed) === 0) return '0.00';
  return pawns > 0 ? `+${fixed}` : `${fixed}`;
}

function uciLineToSan(fen, uciMoves, maxMoves = 5) {
  const chess = new Chess();
  try {
    chess.load(fen);
  } catch {
    return [];
  }
  const sanMoves = [];
  for (let i = 0; i < Math.min(uciMoves.length, maxMoves); i++) {
    const uci = uciMoves[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const m = chess.move({ from, to, promotion });
      if (!m) break;
      sanMoves.push(m.san);
    } catch {
      break;
    }
  }
  return sanMoves;
}

class StockfishService extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.ready = false;
    this.engineName = 'Stockfish 16';
    this.currentFen = null;
    this.currentTurn = 'w';
    this.pendingFen = null;
    this.pvMap = new Map();
    this.lastEmitTs = 0;
    this.emitTimer = null;
    this.currentAnalysis = {
      fen: new Chess().fen(),
      scoreCp: 0,
      mate: null,
      displayScore: '0.00',
      whitePercent: 50,
      depth: 0,
      bestMoves: [],
      analyzing: false,
      engineName: 'Stockfish 16',
      updatedAt: new Date().toISOString(),
    };

    const workerPath = path.join(__dirname, 'stockfish-worker.js');
    if (fs.existsSync(workerPath)) {
      this.startWorker(workerPath);
    }
  }

  startWorker(workerPath) {
    try {
      this.proc = fork(workerPath, [], {
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      });
    } catch (err) {
      console.error('[Stockfish] Failed to fork worker:', err.message);
      this.proc = null;
      return;
    }

    this.proc.on('message', (msg) => {
      if (!msg) return;
      if (msg.type === 'booted') {
        this.send('uci');
      } else if (msg.type === 'line') {
        this.handleLine(msg.line);
      } else if (msg.type === 'error') {
        console.error('[Stockfish] Worker error:', msg.message);
      }
    });

    this.proc.stderr?.on('data', () => {
      // ignore noisy WASM logs
    });

    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
    });
  }

  send(cmd) {
    if (this.proc && this.proc.connected) {
      this.proc.send({ type: 'cmd', cmd });
    }
  }

  handleLine(raw) {
    const line = String(raw || '').trim();
    if (!line) return;

    if (line.startsWith('id name ')) {
      this.engineName = line.slice(8).trim() || 'Stockfish 16';
    } else if (line === 'uciok') {
      this.send('setoption name MultiPV value 3');
      this.send('isready');
    } else if (line === 'readyok') {
      this.ready = true;
      if (this.pendingFen) {
        const fen = this.pendingFen;
        this.pendingFen = null;
        this.analyze(fen);
      }
    } else if (line.startsWith('info ')) {
      this.parseInfoLine(line);
    } else if (line.startsWith('bestmove ')) {
      this.flushAnalysis(false);
    }
  }

  parseInfoLine(line) {
    if (!this.currentFen || line.includes('lowerbound') || line.includes('upperbound')) {
      return;
    }
    const pvIdx = line.indexOf(' pv ');
    if (pvIdx === -1) return;

    const meta = line.slice(0, pvIdx);
    const pvMoves = line.slice(pvIdx + 4).trim().split(/\s+/).filter(Boolean);
    if (pvMoves.length === 0) return;

    const depthMatch = meta.match(/\bdepth\s+(\d+)/);
    const multipvMatch = meta.match(/\bmultipv\s+(\d+)/);
    const cpMatch = meta.match(/\bscore\s+cp\s+(-?\d+)/);
    const mateMatch = meta.match(/\bscore\s+mate\s+(-?\d+)/);

    const depth = depthMatch ? Number(depthMatch[1]) : 0;
    const rank = multipvMatch ? Number(multipvMatch[1]) : 1;

    if (!cpMatch && !mateMatch) return;

    const turnSign = this.currentTurn === 'w' ? 1 : -1;
    let scoreCp = null;
    let mate = null;

    if (mateMatch) {
      mate = Number(mateMatch[1]) * turnSign;
    } else if (cpMatch) {
      scoreCp = Number(cpMatch[1]) * turnSign;
    }

    const sanLine = uciLineToSan(this.currentFen, pvMoves, 5);
    if (sanLine.length === 0) return;

    this.pvMap.set(rank, {
      rank,
      uci: pvMoves[0],
      san: sanLine[0],
      lineSan: sanLine,
      scoreCp,
      mate,
      displayScore: formatScore(scoreCp, mate),
      depth,
    });

    this.scheduleEmit();
  }

  scheduleEmit() {
    const now = Date.now();
    if (now - this.lastEmitTs >= 180) {
      this.flushAnalysis(true);
    } else if (!this.emitTimer) {
      this.emitTimer = setTimeout(() => {
        this.emitTimer = null;
        this.flushAnalysis(true);
      }, 180);
    }
  }

  flushAnalysis(analyzing) {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    this.lastEmitTs = Date.now();

    const bestMoves = Array.from(this.pvMap.values())
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 3);

    const top = bestMoves[0];
    const scoreCp = top ? top.scoreCp : this.currentAnalysis.scoreCp;
    const mate = top ? top.mate : this.currentAnalysis.mate;
    const depth = top ? top.depth : 0;

    this.currentAnalysis = {
      fen: this.currentFen,
      scoreCp,
      mate,
      displayScore: formatScore(scoreCp, mate),
      whitePercent: cpToWhitePercent(scoreCp, mate),
      depth,
      bestMoves,
      analyzing,
      engineName: this.engineName,
      updatedAt: new Date().toISOString(),
    };

    this.emit('analysis', this.currentAnalysis);
  }

  getLatest() {
    return this.currentAnalysis;
  }

  analyze(fen) {
    if (!fen) return;

    const chess = new Chess();
    try {
      chess.load(fen);
    } catch {
      return;
    }

    if (chess.isGameOver()) {
      this.send('stop');
      this.currentFen = fen;
      this.pvMap.clear();
      let scoreCp = 0;
      let mate = null;
      let displayScore = '0.00';
      let whitePercent = 50;
      if (chess.isCheckmate()) {
        const whiteWon = chess.turn() === 'b';
        scoreCp = null;
        mate = 0;
        displayScore = whiteWon ? '1-0' : '0-1';
        whitePercent = whiteWon ? 100 : 0;
      }
      this.currentAnalysis = {
        fen,
        scoreCp,
        mate,
        displayScore,
        whitePercent,
        depth: 0,
        bestMoves: [],
        analyzing: false,
        engineName: this.engineName,
        updatedAt: new Date().toISOString(),
      };
      this.emit('analysis', this.currentAnalysis);
      return;
    }

    this.currentFen = fen;
    this.currentTurn = chess.turn();
    this.pvMap.clear();

    this.currentAnalysis = {
      ...this.currentAnalysis,
      fen,
      analyzing: Boolean(this.ready),
      updatedAt: new Date().toISOString(),
    };
    this.emit('analysis', this.currentAnalysis);

    if (!this.proc || !this.ready) {
      this.pendingFen = fen;
      return;
    }

    this.send('stop');
    this.send(`position fen ${fen}`);
    this.send(`go depth ${config.STOCKFISH_DEPTH} movetime ${config.STOCKFISH_MOVETIME_MS}`);
  }

  shutdown() {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    if (this.proc) {
      try {
        this.send('quit');
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}

module.exports = StockfishService;
