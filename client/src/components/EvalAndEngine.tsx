import React from 'react';
import { Cpu, Sparkles } from 'lucide-react';
import type { EngineAnalysis } from '../types';

interface EvalAndEngineProps {
  analysis: EngineAnalysis | null;
  status: string;
  compact: boolean;
}

export const EvalAndEngine: React.FC<EvalAndEngineProps> = ({ analysis, status, compact }) => {
  const whitePercent = analysis ? analysis.whitePercent : 50;
  const displayScore = analysis ? analysis.displayScore : '0.00';
  const depth = analysis?.depth || 0;
  const analyzing = Boolean(analysis?.analyzing);
  const bestMoves = analysis?.bestMoves || [];

  const advantageLabel = (() => {
    if (status === 'checkmate') {
      return displayScore === '1-0' ? 'White wins' : 'Black wins';
    }
    if (status === 'stalemate' || status === 'draw' || status === 'threefold' || status === 'insufficient') {
      return 'Draw';
    }
    if (!analysis) return 'Equal';
    if (typeof analysis.mate === 'number' && analysis.mate !== 0) {
      return analysis.mate > 0 ? `White mates in ${analysis.mate}` : `Black mates in ${Math.abs(analysis.mate)}`;
    }
    if (typeof analysis.scoreCp === 'number') {
      if (Math.abs(analysis.scoreCp) <= 15) return 'Equal';
      return analysis.scoreCp > 0 ? 'White advantage' : 'Black advantage';
    }
    return 'Equal';
  })();

  const isWhiteWinning = whitePercent >= 50;

  return (
    <div className="cm-engine-section">
      {/* 3. Evaluation Bar immediately below the chessboard */}
      <div className="cm-eval-bar-container" aria-label={`Position evaluation ${displayScore}`}>
        <div className="cm-eval-bar-track">
          <div
            className="cm-eval-bar-white"
            style={{ width: `${whitePercent}%` }}
          />
          <div className="cm-eval-bar-midline" />
          <span
            className={`cm-eval-score ${isWhiteWinning ? 'cm-eval-score-left' : 'cm-eval-score-right'}`}
          >
            {displayScore}
          </span>
        </div>
        <div className="cm-eval-meta">
          <span className="cm-eval-label">{advantageLabel}</span>
          <span className="cm-eval-depth">
            <Cpu size={12} />
            {analyzing ? `Stockfish · d${depth || '…'}` : depth > 0 ? `Stockfish · depth ${depth}` : 'Stockfish ready'}
          </span>
        </div>
      </div>

      {/* 4. Stockfish Best Move Recommendations */}
      <div className="cm-best-moves">
        <div className="cm-best-moves-header">
          <span className="cm-best-moves-title">
            <Sparkles size={13} />
            Best Moves
          </span>
          {analyzing && <span className="cm-analyzing-pill">Calculating…</span>}
        </div>

        {bestMoves.length === 0 ? (
          <div className="cm-best-empty">
            {status === 'checkmate' || status === 'stalemate' || status === 'draw'
              ? 'Game over — no further moves.'
              : analyzing
                ? 'Analyzing position…'
                : 'Waiting for Stockfish analysis…'}
          </div>
        ) : (
          <div className="cm-best-list">
            {bestMoves.slice(0, compact ? 3 : 3).map((bm, idx) => (
              <div
                key={`${bm.rank}-${bm.uci}`}
                className={`cm-best-item ${idx === 0 ? 'cm-best-top' : ''}`}
              >
                <span className="cm-best-rank">#{idx + 1}</span>
                <span className="cm-best-san">{bm.san}</span>
                <span className="cm-best-eval">{bm.displayScore}</span>
                {!compact && bm.lineSan.length > 1 && (
                  <span className="cm-best-line">{bm.lineSan.slice(1).join(' ')}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
