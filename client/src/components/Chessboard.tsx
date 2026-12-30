import React, { useMemo, useState, useRef } from 'react';
import { Chess, Square } from 'chess.js';
import { ChessPiece } from '../lib/pieces';
import type { BoardTheme, Orientation } from '../types';

interface ChessboardProps {
  fen: string;
  orientation: Orientation;
  theme: BoardTheme;
  isHost: boolean;
  isReviewMode: boolean;
  lastMove: { from: string; to: string } | null;
  onMove: (from: string, to: string, promotion?: string) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export const Chessboard: React.FC<ChessboardProps> = ({
  fen,
  orientation,
  theme,
  isHost,
  isReviewMode,
  lastMove,
  onMove,
}) => {
  const [selected, setSelected] = useState<string | null>(null);
  const [draggingFrom, setDraggingFrom] = useState<string | null>(null);
  const [promotionPending, setPromotionPending] = useState<{
    from: string;
    to: string;
    color: 'w' | 'b';
  } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const canInteract = isHost && !isReviewMode;

  const { chess, boardMap, kingInCheckSquare } = useMemo(() => {
    const c = new Chess();
    try {
      c.load(fen);
    } catch {
      // fallback to start position
    }
    const map = new Map<string, { type: string; color: 'w' | 'b' }>();
    const grid = c.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const piece = grid[r][f];
        if (piece) {
          map.set(piece.square, { type: piece.type, color: piece.color });
        }
      }
    }
    let checkSq: string | null = null;
    if (c.isCheck()) {
      const turn = c.turn();
      for (const [sq, p] of map.entries()) {
        if (p.type === 'k' && p.color === turn) {
          checkSq = sq;
          break;
        }
      }
    }
    return { chess: c, boardMap: map, kingInCheckSquare: checkSq };
  }, [fen]);

  const legalMovesForSelected = useMemo(() => {
    const targets = new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    if (!canInteract || !selected) return targets;
    try {
      const moves = chess.moves({ square: selected as Square, verbose: true });
      for (const m of moves) {
        targets.set(m.to, {
          isCapture: Boolean(m.captured || m.flags.includes('e')),
          isPromotion: Boolean(m.promotion),
        });
      }
    } catch {
      // ignore
    }
    return targets;
  }, [chess, selected, canInteract]);

  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();
  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();

  const tryExecuteMove = (from: string, to: string) => {
    if (!canInteract || from === to) return false;
    try {
      const moves = chess.moves({ square: from as Square, verbose: true });
      const candidates = moves.filter((m) => m.to === to);
      if (candidates.length === 0) return false;

      if (candidates.some((m) => m.promotion)) {
        const piece = boardMap.get(from);
        setPromotionPending({ from, to, color: piece?.color || chess.turn() });
        setSelected(null);
        return true;
      }

      setSelected(null);
      setDraggingFrom(null);
      onMove(from, to);
      return true;
    } catch {
      return false;
    }
  };

  const handleSquareClick = (sq: string) => {
    if (!canInteract) return;
    if (selected) {
      if (selected === sq) {
        setSelected(null);
        return;
      }
      if (tryExecuteMove(selected, sq)) {
        return;
      }
    }
    const piece = boardMap.get(sq);
    if (piece && piece.color === chess.turn()) {
      setSelected(sq);
    } else {
      setSelected(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, sq: string) => {
    if (!canInteract) {
      e.preventDefault();
      return;
    }
    const piece = boardMap.get(sq);
    if (!piece || piece.color !== chess.turn()) {
      e.preventDefault();
      return;
    }
    setDraggingFrom(sq);
    setSelected(sq);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', sq);
  };

  const handleDrop = (e: React.DragEvent, sq: string) => {
    e.preventDefault();
    const from = draggingFrom || e.dataTransfer.getData('text/plain');
    setDraggingFrom(null);
    if (from && from !== sq) {
      tryExecuteMove(from, sq);
    }
  };

  const handleDragEnd = () => {
    setDraggingFrom(null);
  };

  const choosePromotion = (pieceChar: 'q' | 'r' | 'b' | 'n') => {
    if (!promotionPending) return;
    const { from, to } = promotionPending;
    setPromotionPending(null);
    onMove(from, to, pieceChar);
  };

  return (
    <div className={`cm-board-wrapper cm-theme-${theme}`} ref={boardRef}>
      <div className="cm-board" role="grid" aria-label="Chess Matrouh live chessboard">
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, fIdx) => {
            const sq = `${file}${rank}`;
            const fileNum = FILES.indexOf(file);
            const rankNum = Number(rank);
            const isLight = (fileNum + rankNum) % 2 === 0;
            const piece = boardMap.get(sq);
            const isSelected = selected === sq;
            const isLastFrom = lastMove?.from === sq;
            const isLastTo = lastMove?.to === sq;
            const isCheck = kingInCheckSquare === sq;
            const moveHint = legalMovesForSelected.get(sq);
            const showRank = fIdx === 0;
            const showFile = rIdx === 7;

            const squareClasses = [
              'cm-sq',
              isLight ? 'cm-sq-light' : 'cm-sq-dark',
              isLastFrom || isLastTo ? 'cm-sq-last' : '',
              isSelected ? 'cm-sq-selected' : '',
              isCheck ? 'cm-sq-check' : '',
              canInteract && piece && piece.color === chess.turn() ? 'cm-sq-interactive' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <div
                key={sq}
                className={squareClasses}
                data-square={sq}
                onClick={() => handleSquareClick(sq)}
                onDragOver={(e) => canInteract && e.preventDefault()}
                onDrop={(e) => handleDrop(e, sq)}
              >
                {showRank && (
                  <span className="cm-coord cm-coord-rank">{rank}</span>
                )}
                {showFile && (
                  <span className="cm-coord cm-coord-file">{file}</span>
                )}

                {piece && (
                  <div
                    className={`cm-piece-wrap ${draggingFrom === sq ? 'cm-dragging' : ''}`}
                    draggable={canInteract && piece.color === chess.turn()}
                    onDragStart={(e) => handleDragStart(e, sq)}
                    onDragEnd={handleDragEnd}
                  >
                    <ChessPiece
                      code={`${piece.color}${piece.type.toUpperCase()}`}
                      theme={theme}
                    />
                  </div>
                )}

                {moveHint && (
                  <span
                    className={
                      moveHint.isCapture ? 'cm-move-ring' : 'cm-move-dot'
                    }
                  />
                )}
              </div>
            );
          })
        )}
      </div>

      {isReviewMode && (
        <div className="cm-review-badge">
          Reviewing past move (Live game continues)
        </div>
      )}

      {promotionPending && (
        <div className="cm-promo-backdrop" onClick={() => setPromotionPending(null)}>
          <div className="cm-promo-modal" onClick={(e) => e.stopPropagation()}>
            <div className="cm-promo-title">Promote pawn</div>
            <div className="cm-promo-grid">
              {(['q', 'r', 'b', 'n'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  className="cm-promo-btn"
                  onClick={() => choosePromotion(p)}
                  title={p === 'q' ? 'Queen' : p === 'r' ? 'Rook' : p === 'b' ? 'Bishop' : 'Knight'}
                >
                  <ChessPiece code={`${promotionPending.color}${p.toUpperCase()}`} theme={theme} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
