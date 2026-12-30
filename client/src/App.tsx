import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  Users,
  Smartphone,
  Settings,
  LogOut,
  Wifi,
  WifiOff,
  Undo2,
  FlipVertical2,
  Crown,
  Camera,
  Pencil,
  Check,
} from 'lucide-react';
import {
  apiRequest,
  getStoredToken,
  setStoredToken,
  getStoredDisplayName,
  setStoredDisplayName,
  getStoredCompactMode,
  setStoredCompactMode,
} from './lib/api';
import { AuthView } from './components/AuthView';
import { Chessboard } from './components/Chessboard';
import { EvalAndEngine } from './components/EvalAndEngine';
import { MoveHistory } from './components/MoveHistory';
import { LiveChat } from './components/LiveChat';
import { HostPanel } from './components/HostPanel';
import { CameraModal } from './components/CameraModal';
import type {
  BoardTheme,
  ChatMessage,
  EngineAnalysis,
  GameState,
  PresenceInfo,
  UserSession,
} from './types';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [hasHost, setHasHost] = useState(true);
  const [requireHostSetupCode, setRequireHostSetupCode] = useState(false);
  const [user, setUser] = useState<UserSession | null>(null);
  const [authNotice, setAuthNotice] = useState('');

  // Viewer display name (asked once per session)
  const [displayName, setDisplayName] = useState<string>(() => getStoredDisplayName());
  const [nameDraft, setNameDraft] = useState('');
  const [nameError, setNameError] = useState('');

  // Real-time state
  const [connected, setConnected] = useState(false);
  const [game, setGame] = useState<GameState | null>(null);
  const [analysis, setAnalysis] = useState<EngineAnalysis | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [presence, setPresence] = useState<PresenceInfo>({
    viewerCount: 0,
    connectionsCount: 0,
    hostOnline: false,
    activeViewers: [],
  });
  const [isBlocked, setIsBlocked] = useState(false);

  // Move review (null = live board)
  const [reviewPly, setReviewPly] = useState<number | null>(null);

  // UI toggles
  const [compactMode, setCompactMode] = useState<boolean>(() => getStoredCompactMode());
  const [hostPanelOpen, setHostPanelOpen] = useState(false);
  const [cameraColor, setCameraColor] = useState<'w' | 'b' | null>(null);
  const [editingPlayer, setEditingPlayer] = useState<'w' | 'b' | null>(null);
  const [playerNameDraft, setPlayerNameDraft] = useState('');
  const [toast, setToast] = useState<string>('');

  const socketRef = useRef<Socket | null>(null);
  const gameVersionRef = useRef<number>(1);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2600);
  }, []);

  // Keep version ref up to date
  useEffect(() => {
    if (game) {
      gameVersionRef.current = game.version;
    }
  }, [game?.version]);

  // Initial auth check
  useEffect(() => {
    apiRequest<{
      authenticated: boolean;
      user: UserSession | null;
      hasHost: boolean;
      requireHostSetupCode: boolean;
    }>('/api/auth/me')
      .then((res) => {
        setHasHost(res.hasHost);
        setRequireHostSetupCode(res.requireHostSetupCode);
        if (res.authenticated && res.user) {
          setUser(res.user);
          if (res.user.role === 'viewer' && res.user.blocked) {
            setIsBlocked(true);
          }
        }
      })
      .catch(() => {})
      .finally(() => setBooting(false));
  }, []);

  // Connect Socket.IO whenever authenticated
  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setConnected(false);
      return;
    }

    const token = getStoredToken();
    const socket = io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
      auth: {
        token: token || undefined,
        displayName: user.role === 'viewer' ? displayName : user.displayName,
      },
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('request_sync');
    });

    socket.on('disconnect', () => {
      setConnected(false);
    });

    socket.on('sync_state', (payload) => {
      if (payload.game) {
        setGame(payload.game);
        gameVersionRef.current = payload.game.version;
      }
      if (payload.analysis) setAnalysis(payload.analysis);
      if (Array.isArray(payload.messages)) setMessages(payload.messages);
      if (payload.presence) setPresence(payload.presence);
      if (typeof payload.blocked === 'boolean') setIsBlocked(payload.blocked);
    });

    socket.on('game:state', (nextGame: GameState) => {
      setGame(nextGame);
      gameVersionRef.current = nextGame.version;
    });

    socket.on('analysis', (nextAnalysis: EngineAnalysis) => {
      setAnalysis(nextAnalysis);
    });

    socket.on('presence', (nextPresence: PresenceInfo) => {
      setPresence(nextPresence);
    });

    socket.on('chat:message', (msg: ChatMessage) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
    });

    socket.on('chat:deleted', ({ id }: { id: number }) => {
      setMessages((prev) => prev.filter((m) => m.id !== id));
    });

    socket.on('chat:cleared', () => {
      setMessages([]);
    });

    socket.on('chat:blocked_participant', ({ viewerSessionId }: { viewerSessionId: string }) => {
      setMessages((prev) => prev.filter((m) => m.viewerSessionId !== viewerSessionId));
    });

    socket.on('chat:you_are_blocked', (payload: { message?: string }) => {
      setIsBlocked(true);
      showToast(payload?.message || 'You have been blocked from chat.');
    });

    socket.on('chat:you_are_unblocked', () => {
      setIsBlocked(false);
      showToast('You have been unblocked by the host.');
    });

    socket.on('credentials_rotated', (payload: { message?: string }) => {
      setStoredToken(null);
      setUser(null);
      setAuthNotice(payload?.message || 'Viewer credentials were updated. Please sign in again.');
    });

    socket.on('connect_error', (err) => {
      if (err.message === 'Unauthorized') {
        setStoredToken(null);
        setUser(null);
        setAuthNotice('Your session expired. Please sign in again.');
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user, showToast]);

  // Keep socket display name synced if viewer sets it right after connecting
  useEffect(() => {
    if (connected && user?.role === 'viewer' && displayName && socketRef.current) {
      socketRef.current.emit('set_display_name', { displayName });
    }
  }, [connected, user?.role, displayName]);

  // Reset review mode when a new game starts or board resets
  useEffect(() => {
    if (game && game.moves.length === 0) {
      setReviewPly(null);
    } else if (game && reviewPly !== null && reviewPly > game.moves.length) {
      setReviewPly(null);
    }
  }, [game?.moves.length]);

  const toggleCompactMode = () => {
    setCompactMode((prev) => {
      const next = !prev;
      setStoredCompactMode(next);
      return next;
    });
  };

  const handleAuthenticated = (nextUser: UserSession) => {
    setAuthNotice('');
    setHasHost(true);
    setUser(nextUser);
    setIsBlocked(Boolean(nextUser.blocked));
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
    setGame(null);
    setHostPanelOpen(false);
    setReviewPly(null);
  };

  const handleSaveDisplayName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim().replace(/\s{2,}/g, ' ').slice(0, 32);
    if (cleaned.length < 2) {
      setNameError('Please enter at least 2 characters.');
      return;
    }
    setNameError('');
    setStoredDisplayName(cleaned);
    setDisplayName(cleaned);
    socketRef.current?.emit('set_display_name', { displayName: cleaned });
  };

  // Host actions
  const handleMove = (from: string, to: string, promotion?: string) => {
    if (!socketRef.current || user?.role !== 'host') return;
    socketRef.current.emit(
      'game:move',
      { from, to, promotion, expectedVersion: gameVersionRef.current },
      (ack: { ok: boolean; error?: string }) => {
        if (ack && !ack.ok && ack.error) {
          showToast(ack.error);
        }
      }
    );
  };

  const handleUndo = () => {
    socketRef.current?.emit('game:undo', {}, (ack: { ok: boolean; error?: string }) => {
      if (ack && !ack.ok && ack.error) showToast(ack.error);
    });
  };

  const handleReset = () => {
    socketRef.current?.emit('game:reset', {}, () => showToast('Board reset.'));
  };

  const handleNewGame = (opts: { whiteName: string; blackName: string; eventTitle: string }) => {
    socketRef.current?.emit('game:new', opts, () => showToast('New game started!'));
  };

  const handleSetTheme = (theme: BoardTheme) => {
    socketRef.current?.emit('game:theme', { theme }, () => {
      showToast(theme === 'lichess' ? 'Lichess Classic theme active.' : 'Chess.com Green theme active.');
    });
  };

  const handleFlipBoard = () => {
    socketRef.current?.emit('game:orientation', {});
  };

  const handleSaveSettings = (opts: { whiteName: string; blackName: string; eventTitle: string }) => {
    socketRef.current?.emit('game:settings', opts, () => showToast('Game details saved.'));
  };

  const handleSavePlayerPhoto = (color: 'w' | 'b', photo: string) => {
    socketRef.current?.emit('game:player_photo', { color, photo }, (ack: { ok: boolean; error?: string }) => {
      if (ack && !ack.ok && ack.error) {
        showToast(ack.error);
      } else {
        showToast(photo ? 'Player photo updated!' : 'Player photo removed.');
      }
    });
  };

  const startEditPlayer = (color: 'w' | 'b', currentName: string) => {
    setEditingPlayer(color);
    setPlayerNameDraft(currentName);
  };

  const commitEditPlayer = () => {
    if (!editingPlayer || !game) {
      setEditingPlayer(null);
      return;
    }
    const clean = playerNameDraft.trim().slice(0, 48);
    if (clean) {
      socketRef.current?.emit(
        'game:settings',
        editingPlayer === 'w'
          ? { whiteName: clean, blackName: game.blackName, eventTitle: game.eventTitle }
          : { whiteName: game.whiteName, blackName: clean, eventTitle: game.eventTitle },
        () => showToast('Player name updated.')
      );
    }
    setEditingPlayer(null);
  };

  // Chat actions
  const handleSendMessage = async (text: string) => {
    return new Promise<void>((resolve, reject) => {
      if (!socketRef.current) {
        reject(new Error('Not connected to server.'));
        return;
      }
      socketRef.current.emit(
        'chat:send',
        { text, displayName },
        (ack: { ok: boolean; error?: string }) => {
          if (ack && !ack.ok) {
            reject(new Error(ack.error || 'Could not send message.'));
          } else {
            resolve();
          }
        }
      );
    });
  };

  const handleDeleteMessage = (id: number) => {
    socketRef.current?.emit('chat:delete', { id });
  };

  const handleBlockParticipant = (viewerSessionId: string, name: string) => {
    if (window.confirm(`Block "${name}" from the live chat?`)) {
      socketRef.current?.emit('chat:block', { viewerSessionId, displayName: name }, () => {
        showToast(`${name} blocked.`);
      });
    }
  };

  const handleUnblockParticipant = (viewerSessionId: string) => {
    socketRef.current?.emit('chat:unblock', { viewerSessionId }, () => {
      showToast('Participant unblocked.');
    });
  };

  const handleClearChat = () => {
    socketRef.current?.emit('chat:clear', {}, () => showToast('Chat cleared.'));
  };

  // Determine displayed FEN & lastMove (supports reviewing history without changing live board)
  const { displayedFen, displayedLastMove, isReviewMode } = useMemo(() => {
    if (!game) {
      return { displayedFen: START_FEN, displayedLastMove: null, isReviewMode: false };
    }
    if (reviewPly === null || reviewPly >= game.moves.length) {
      return {
        displayedFen: game.fen,
        displayedLastMove: game.lastMove ? { from: game.lastMove.from, to: game.lastMove.to } : null,
        isReviewMode: false,
      };
    }
    if (reviewPly <= 0) {
      return { displayedFen: START_FEN, displayedLastMove: null, isReviewMode: true };
    }
    const move = game.moves[reviewPly - 1];
    return {
      displayedFen: move.fenAfter,
      displayedLastMove: { from: move.from, to: move.to },
      isReviewMode: true,
    };
  }, [game, reviewPly]);

  if (booting) {
    return (
      <div className="cm-loading-screen">
        <div className="cm-brand-mark">♞</div>
        <div className="cm-loading-text">Loading Matruh-Chess…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        hasHost={hasHost}
        requireHostSetupCode={requireHostSetupCode}
        onAuthenticated={handleAuthenticated}
        notice={authNotice}
      />
    );
  }

  const isHost = user.role === 'host';
  const needsViewerName = !isHost && !displayName;

  const topPlayer = game
    ? game.orientation === 'w'
      ? { name: game.blackName, photo: game.blackPhoto, color: 'b' as const }
      : { name: game.whiteName, photo: game.whitePhoto, color: 'w' as const }
    : { name: 'Black', photo: '', color: 'b' as const };
  const bottomPlayer = game
    ? game.orientation === 'w'
      ? { name: game.whiteName, photo: game.whitePhoto, color: 'w' as const }
      : { name: game.blackName, photo: game.blackPhoto, color: 'b' as const }
    : { name: 'White', photo: '', color: 'w' as const };

  const renderPlayerBar = (player: { name: string; photo: string; color: 'w' | 'b' }, isTop: boolean) => {
    const isEditing = editingPlayer === player.color;
    return (
      <div className="cm-player-bar">
        <div className="cm-player-identity">
          {player.photo ? (
            <img
              src={player.photo}
              alt={player.name}
              className={`cm-player-avatar ${player.color === 'w' ? 'cm-avatar-w' : 'cm-avatar-b'}`}
            />
          ) : (
            <span className={`cm-player-swatch-lg ${player.color === 'w' ? 'swatch-w' : 'swatch-b'}`} />
          )}

          {isEditing ? (
            <form
              className="cm-player-edit-form"
              onSubmit={(e) => {
                e.preventDefault();
                commitEditPlayer();
              }}
            >
              <input
                type="text"
                className="cm-player-edit-input"
                value={playerNameDraft}
                onChange={(e) => setPlayerNameDraft(e.target.value)}
                maxLength={48}
                autoFocus
                onBlur={commitEditPlayer}
              />
              <button type="submit" className="cm-inline-icon-btn" aria-label="Save name">
                <Check size={13} />
              </button>
            </form>
          ) : (
            <span className="cm-player-name">{player.name}</span>
          )}

          {isHost && !isEditing && (
            <div className="cm-player-host-tools">
              <button
                type="button"
                className="cm-inline-icon-btn"
                onClick={() => startEditPlayer(player.color, player.name)}
                title={`Edit ${player.color === 'w' ? 'White' : 'Black'} player name`}
                aria-label="Edit player name"
              >
                <Pencil size={12} />
              </button>
              <button
                type="button"
                className="cm-inline-icon-btn"
                onClick={() => setCameraColor(player.color)}
                title={`Take photo for ${player.name}`}
                aria-label="Take player photo"
              >
                <Camera size={13} />
              </button>
            </div>
          )}
        </div>

        <span className={isTop ? 'cm-event-badge' : 'cm-role-badge'}>
          {isTop ? (
            <>
              {isHost && <Crown size={11} />}
              {game?.eventTitle}
            </>
          ) : isHost ? (
            'Host'
          ) : (
            'Viewer'
          )}
        </span>
      </div>
    );
  };

  return (
    <div className={`cm-app ${compactMode ? 'cm-compact' : ''}`}>
      {/* 1. Application Header: Chess Matrouh — Created by Mohamed Zaki */}
      <header className="cm-header">
        <div className="cm-header-brand">
          <span className="cm-header-logo" aria-hidden="true">♞</span>
          <div className="cm-header-titles">
            <h1 className="cm-title">Matruh-Chess</h1>
            <p className="cm-subtitle">created by : Mohamed zaki</p>
          </div>
        </div>

        <div className="cm-header-actions">
          <span
            className={`cm-conn-pill ${connected ? 'cm-conn-live' : 'cm-conn-off'}`}
            title={connected ? 'Connected live' : 'Reconnecting…'}
          >
            {connected ? <Wifi size={12} /> : <WifiOff size={12} />}
            <span className="cm-hide-xs">{connected ? 'LIVE' : 'SYNC…'}</span>
          </span>

          <span className="cm-viewers-pill" title="Connected viewers">
            <Users size={12} />
            <span>{presence.viewerCount}</span>
          </span>

          <button
            type="button"
            className={`cm-action-btn cm-compact-btn ${compactMode ? 'cm-compact-active' : ''}`}
            onClick={toggleCompactMode}
            title="Toggle Mobile Compact Mode"
          >
            <Smartphone size={14} />
            <span className="cm-btn-label">Mobile Compact Mode</span>
          </button>

          {isHost && (
            <>
              <button
                type="button"
                className="cm-action-btn cm-icon-only"
                onClick={handleUndo}
                disabled={!game || game.moves.length === 0}
                title="Undo last move"
                aria-label="Undo last move"
              >
                <Undo2 size={14} />
              </button>
              <button
                type="button"
                className="cm-action-btn cm-icon-only"
                onClick={handleFlipBoard}
                title="Flip board"
                aria-label="Flip board"
              >
                <FlipVertical2 size={14} />
              </button>
              <button
                type="button"
                className="cm-action-btn cm-host-btn"
                onClick={() => setHostPanelOpen(true)}
                title="Host controls, theme & WhatsApp share"
              >
                <Settings size={14} />
                <span className="cm-hide-xs">Host Panel</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="cm-action-btn cm-icon-only"
            onClick={handleLogout}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={14} />
          </button>
        </div>
      </header>

      {/* Main Content — Strict Visual Order: Board -> Eval Bar -> Best Moves -> Move History -> Live Chat */}
      <main className="cm-main">
        {/* 2. Chessboard */}
        <section className="cm-board-section">
          {game && renderPlayerBar(topPlayer, true)}

          <Chessboard
            fen={displayedFen}
            orientation={game?.orientation || 'w'}
            theme={game?.boardTheme || 'lichess'}
            isHost={isHost}
            isReviewMode={isReviewMode}
            lastMove={displayedLastMove}
            onMove={handleMove}
          />

          {game && renderPlayerBar(bottomPlayer, false)}
        </section>

        {/* 3. Eval Bar + 4. Stockfish Best Moves + 5. Move History + 6. Live Chat */}
        <div className="cm-side-column">
          <EvalAndEngine
            analysis={analysis}
            status={game?.status || 'active'}
            compact={compactMode}
          />

          <MoveHistory
            moves={game?.moves || []}
            pgn={game?.pgn || ''}
            turn={game?.turn || 'w'}
            status={game?.status || 'active'}
            winner={game?.winner || null}
            reviewPly={reviewPly}
            onSelectPly={setReviewPly}
          />

          <LiveChat
            messages={messages}
            isHost={isHost}
            isBlocked={isBlocked}
            displayName={isHost ? user.displayName || 'Host' : displayName}
            onSendMessage={handleSendMessage}
            onDeleteMessage={handleDeleteMessage}
            onBlockParticipant={handleBlockParticipant}
          />
        </div>
      </main>

      {/* One-time Display Name Prompt for Viewers */}
      {needsViewerName && (
        <div className="cm-modal-backdrop">
          <div className="cm-name-modal" role="dialog" aria-label="Choose your display name">
            <div className="cm-brand-mark cm-brand-mark-sm">♞</div>
            <h2>Welcome to Matruh-Chess</h2>
            <p>
              Choose your display name for the live chat. You only need to do this once for your session.
            </p>
            <form onSubmit={handleSaveDisplayName} className="cm-stack">
              <input
                type="text"
                className="cm-input"
                placeholder="Your name (e.g. Ahmed)"
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={32}
                autoFocus
                required
              />
              {nameError && <div className="cm-auth-error">{nameError}</div>}
              <button type="submit" className="cm-btn cm-btn-primary cm-btn-lg">
                Join Live Broadcast &amp; Chat
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Host Control & WhatsApp Share Panel */}
      {isHost && game && (
        <HostPanel
          open={hostPanelOpen}
          onClose={() => setHostPanelOpen(false)}
          game={game}
          viewerCount={presence.viewerCount}
          onUndo={handleUndo}
          onReset={handleReset}
          onNewGame={handleNewGame}
          onSetTheme={handleSetTheme}
          onFlipBoard={handleFlipBoard}
          onSaveSettings={handleSaveSettings}
          onClearChat={handleClearChat}
          onUnblock={handleUnblockParticipant}
        />
      )}

      {/* Camera Photo Modal for White / Black Player */}
      {isHost && game && cameraColor && (
        <CameraModal
          open={Boolean(cameraColor)}
          playerColor={cameraColor}
          playerName={cameraColor === 'w' ? game.whiteName : game.blackName}
          currentPhoto={cameraColor === 'w' ? game.whitePhoto : game.blackPhoto}
          onSave={handleSavePlayerPhoto}
          onClose={() => setCameraColor(null)}
        />
      )}

      {toast && <div className="cm-toast">{toast}</div>}
    </div>
  );
}
