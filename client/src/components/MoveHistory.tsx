import React, { useEffect, useRef, useState } from 'react';
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Radio, Copy, Check } from 'lucide-react';
import type { MoveRecord } from '../types';

interface MoveHistoryProps {
  moves: MoveRecord[];
  pgn: string;
  turn: 'w' | 'b';
  status: string;
  winner: 'w' | 'b' | null;
  reviewPly: number | null; // null = live
  onSelectPly: (ply: number | null) => void;
}

export const MoveHistory: React.FC<MoveHistoryProps> = ({
  moves,
  pgn,
  turn,
  status,
  winner,
  reviewPly,
  onSelectPly,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [copiedPgn, setCopiedPgn] = useState(false);
  const totalPlies = moves.length;
  const activePly = reviewPly === null ? totalPlies : reviewPly;
  const isReviewing = reviewPly !== null && reviewPly < totalPlies;

  const handleCopyPgn = async () => {
    try {
      await navigator.clipboard.writeText(pgn);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = pgn;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedPgn(true);
    setTimeout(() => setCopiedPgn(false), 1800);
  };

  // Group into pairs (White / Black)
  const pairs: Array<{ moveNumber: number; white: MoveRecord; black?: MoveRecord }> = [];
  for (let i = 0; i < moves.length; i += 2) {
    pairs.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: moves[i],
      black: moves[i + 1],
    });
  }

  useEffect(() => {
    if (reviewPly === null && scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [moves.length, reviewPly]);

  const statusText = (() => {
    if (status === 'checkmate') {
      return `Checkmate · ${winner === 'w' ? 'White' : 'Black'} wins`;
    }
    if (status === 'stalemate') return 'Stalemate · Draw';
    if (status === 'threefold') return 'Draw by repetition';
    if (status === 'insufficient') return 'Draw · Insufficient material';
    if (status === 'draw') return 'Draw';
    if (status === 'check') return `${turn === 'w' ? 'White' : 'Black'} to move (Check!)`;
    return `${turn === 'w' ? 'White' : 'Black'} to move`;
  })();

  const goFirst = () => onSelectPly(0);
  const goPrev = () => onSelectPly(Math.max(0, activePly - 1));
  const goNext = () => {
    const next = activePly + 1;
    onSelectPly(next >= totalPlies ? null : next);
  };
  const goLive = () => onSelectPly(null);

  return (
    <section className="cm-card cm-moves-section" aria-label="Move history">
      <div className="cm-moves-header">
        <div className="cm-turn-indicator">
          <span className={`cm-turn-dot ${turn === 'w' ? 'cm-turn-white' : 'cm-turn-black'}`} />
          <span className="cm-turn-text">{statusText}</span>
        </div>

        <div className="cm-moves-nav">
          <button
            type="button"
            className="cm-pgn-btn"
            onClick={handleCopyPgn}
            title="Copy game PGN"
          >
            {copiedPgn ? <Check size={11} /> : <Copy size={11} />}
            <span>{copiedPgn ? 'Copied' : 'PGN'}</span>
          </button>
          {isReviewing && (
            <button
              type="button"
              className="cm-live-jump-btn"
              onClick={goLive}
              title="Jump back to live position"
            >
              <Radio size={12} />
              Live
            </button>
          )}
          <button
            type="button"
            className="cm-nav-btn"
            onClick={goFirst}
            disabled={activePly === 0}
            aria-label="First move"
          >
            <ChevronFirst size={14} />
          </button>
          <button
            type="button"
            className="cm-nav-btn"
            onClick={goPrev}
            disabled={activePly === 0}
            aria-label="Previous move"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="cm-nav-btn"
            onClick={goNext}
            disabled={!isReviewing}
            aria-label="Next move"
          >
            <ChevronRight size={14} />
          </button>
          <button
            type="button"
            className="cm-nav-btn"
            onClick={goLive}
            disabled={!isReviewing}
            aria-label="Latest live move"
          >
            <ChevronLast size={14} />
          </button>
        </div>
      </div>

      <div className="cm-moves-list" ref={scrollRef}>
        {pairs.length === 0 ? (
          <div className="cm-moves-empty">No moves yet — waiting for the game to begin.</div>
        ) : (
          pairs.map((pair) => (
            <div key={pair.moveNumber} className="cm-move-pair">
              <span className="cm-move-num">{pair.moveNumber}.</span>
              <button
                type="button"
                className={`cm-move-btn cm-move-white ${activePly === pair.white.ply ? 'cm-move-active' : ''} ${pair.white.ply === totalPlies ? 'cm-move-latest' : ''}`}
                onClick={() => onSelectPly(pair.white.ply === totalPlies ? null : pair.white.ply)}
              >
                {pair.white.san}
              </button>
              {pair.black && (
                <button
                  type="button"
                  className={`cm-move-btn cm-move-black ${activePly === pair.black.ply ? 'cm-move-active' : ''} ${pair.black.ply === totalPlies ? 'cm-move-latest' : ''}`}
                  onClick={() => onSelectPly(pair.black!.ply === totalPlies ? null : pair.black!.ply)}
                >
                  {pair.black.san}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
};
