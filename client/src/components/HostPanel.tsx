import React, { useState, useEffect } from 'react';
import {
  X,
  RotateCcw,
  PlusSquare,
  Undo2,
  FlipVertical2,
  KeyRound,
  RefreshCw,
  Copy,
  Check,
  Share2,
  Eye,
  EyeOff,
  Shield,
  Users,
  Trash2,
} from 'lucide-react';
import { apiRequest, buildInvitationMessage, buildWhatsAppUrl } from '../lib/api';
import type { BoardTheme, BlockedParticipant, GameState, SharedCredentials } from '../types';

interface HostPanelProps {
  open: boolean;
  onClose: () => void;
  game: GameState;
  viewerCount: number;
  onUndo: () => void;
  onReset: () => void;
  onNewGame: (opts: { whiteName: string; blackName: string; eventTitle: string }) => void;
  onSetTheme: (theme: BoardTheme) => void;
  onFlipBoard: () => void;
  onSaveSettings: (opts: { whiteName: string; blackName: string; eventTitle: string }) => void;
  onClearChat: () => void;
  onUnblock: (viewerSessionId: string) => void;
}

export const HostPanel: React.FC<HostPanelProps> = ({
  open,
  onClose,
  game,
  viewerCount,
  onUndo,
  onReset,
  onNewGame,
  onSetTheme,
  onFlipBoard,
  onSaveSettings,
  onClearChat,
  onUnblock,
}) => {
  const [tab, setTab] = useState<'controls' | 'share' | 'moderation'>('share');
  const [creds, setCreds] = useState<SharedCredentials | null>(null);
  const [publicUrl, setPublicUrl] = useState(window.location.origin);
  const [showPass, setShowPass] = useState(true);
  const [editUser, setEditUser] = useState('');
  const [editPass, setEditPass] = useState('');
  const [busyCreds, setBusyCreds] = useState(false);
  const [credsMessage, setCredsMessage] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [whiteName, setWhiteName] = useState(game.whiteName);
  const [blackName, setBlackName] = useState(game.blackName);
  const [eventTitle, setEventTitle] = useState(game.eventTitle);
  const [blocked, setBlocked] = useState<BlockedParticipant[]>([]);

  useEffect(() => {
    setWhiteName(game.whiteName);
    setBlackName(game.blackName);
    setEventTitle(game.eventTitle);
  }, [game.whiteName, game.blackName, game.eventTitle]);

  useEffect(() => {
    if (!open) return;
    apiRequest<{ credentials: SharedCredentials | null; publicUrl: string }>(
      '/api/host/shared-credentials'
    )
      .then((res) => {
        setCreds(res.credentials);
        if (res.credentials) {
          setEditUser(res.credentials.username);
          setEditPass(res.credentials.password);
        }
        setPublicUrl(res.publicUrl || window.location.origin);
      })
      .catch(() => {});

    apiRequest<{ blocked: BlockedParticipant[] }>('/api/host/blocked')
      .then((res) => setBlocked(res.blocked || []))
      .catch(() => {});
  }, [open, tab]);

  if (!open) return null;

  const watchLink = `${publicUrl.replace(/\/$/, '')}/`;
  const inviteMessage = creds
    ? buildInvitationMessage(watchLink, creds.username, creds.password)
    : '';

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // fallback
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const handleGenerateCreds = async () => {
    setBusyCreds(true);
    setCredsMessage('');
    try {
      const res = await apiRequest<{ credentials: SharedCredentials; publicUrl: string }>(
        '/api/host/shared-credentials/generate',
        { method: 'POST' }
      );
      setCreds(res.credentials);
      setEditUser(res.credentials.username);
      setEditPass(res.credentials.password);
      setPublicUrl(res.publicUrl || window.location.origin);
      setCredsMessage('New shared viewer credentials generated.');
    } catch (err: any) {
      setCredsMessage(err.message || 'Failed to generate credentials.');
    } finally {
      setBusyCreds(false);
    }
  };

  const handleSaveCustomCreds = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyCreds(true);
    setCredsMessage('');
    try {
      const res = await apiRequest<{ credentials: SharedCredentials; publicUrl: string }>(
        '/api/host/shared-credentials',
        {
          method: 'PUT',
          body: JSON.stringify({ username: editUser, password: editPass }),
        }
      );
      setCreds(res.credentials);
      setEditUser(res.credentials.username);
      setEditPass(res.credentials.password);
      setCredsMessage('Shared viewer credentials updated.');
    } catch (err: any) {
      setCredsMessage(err.message || 'Failed to update credentials.');
    } finally {
      setBusyCreds(false);
    }
  };

  const handleUnblockClick = (sid: string) => {
    onUnblock(sid);
    setBlocked((prev) => prev.filter((b) => b.viewerSessionId !== sid));
  };

  return (
    <div className="cm-modal-backdrop" onClick={onClose}>
      <div className="cm-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Host Controls">
        <div className="cm-drawer-header">
          <div>
            <h2>Host Control Panel</h2>
            <p className="cm-drawer-sub">
              <Users size={12} /> {viewerCount} viewer{viewerCount === 1 ? '' : 's'} connected
            </p>
          </div>
          <button type="button" className="cm-icon-btn" onClick={onClose} aria-label="Close host panel">
            <X size={18} />
          </button>
        </div>

        <div className="cm-tabs">
          <button
            type="button"
            className={`cm-tab ${tab === 'share' ? 'cm-tab-active' : ''}`}
            onClick={() => setTab('share')}
          >
            <KeyRound size={14} /> Viewer Access
          </button>
          <button
            type="button"
            className={`cm-tab ${tab === 'controls' ? 'cm-tab-active' : ''}`}
            onClick={() => setTab('controls')}
          >
            <PlusSquare size={14} /> Game & Theme
          </button>
          <button
            type="button"
            className={`cm-tab ${tab === 'moderation' ? 'cm-tab-active' : ''}`}
            onClick={() => setTab('moderation')}
          >
            <Shield size={14} /> Moderation
          </button>
        </div>

        <div className="cm-drawer-body">
          {tab === 'share' && (
            <div className="cm-stack">
              <div className="cm-info-box">
                <p>
                  Share <strong>one login</strong> with your WhatsApp group. Every viewer uses the same username &amp; password, then chooses their own display name for chat.
                </p>
              </div>

              {creds ? (
                <div className="cm-cred-card">
                  <div className="cm-cred-row">
                    <span className="cm-cred-label">Viewing Link</span>
                    <div className="cm-cred-val-wrap">
                      <code className="cm-cred-val">{watchLink}</code>
                      <button
                        type="button"
                        className="cm-mini-btn"
                        onClick={() => copyText('url', watchLink)}
                      >
                        {copiedKey === 'url' ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                  <div className="cm-cred-row">
                    <span className="cm-cred-label">Username</span>
                    <div className="cm-cred-val-wrap">
                      <code className="cm-cred-val">{creds.username}</code>
                      <button
                        type="button"
                        className="cm-mini-btn"
                        onClick={() => copyText('user', creds.username)}
                      >
                        {copiedKey === 'user' ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                  <div className="cm-cred-row">
                    <span className="cm-cred-label">Password</span>
                    <div className="cm-cred-val-wrap">
                      <code className="cm-cred-val">
                        {showPass ? creds.password : '••••••••••'}
                      </code>
                      <button
                        type="button"
                        className="cm-mini-btn"
                        onClick={() => setShowPass((v) => !v)}
                        aria-label={showPass ? 'Hide password' : 'Show password'}
                      >
                        {showPass ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>
                      <button
                        type="button"
                        className="cm-mini-btn"
                        onClick={() => copyText('pass', creds.password)}
                      >
                        {copiedKey === 'pass' ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="cm-info-box">No viewer account created yet. Click below to generate one!</div>
              )}

              <div className="cm-share-actions">
                <a
                  href={creds ? buildWhatsAppUrl(inviteMessage) : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`cm-btn cm-btn-whatsapp ${!creds ? 'cm-disabled' : ''}`}
                  onClick={(e) => {
                    if (!creds) e.preventDefault();
                  }}
                >
                  <Share2 size={15} /> Share on WhatsApp
                </a>
                <button
                  type="button"
                  className="cm-btn cm-btn-secondary"
                  disabled={!creds}
                  onClick={() => copyText('invite', inviteMessage)}
                >
                  {copiedKey === 'invite' ? <Check size={15} /> : <Copy size={15} />}
                  {copiedKey === 'invite' ? 'Invitation Copied!' : 'Copy Invitation'}
                </button>
              </div>

              <button
                type="button"
                className="cm-btn cm-btn-primary"
                onClick={handleGenerateCreds}
                disabled={busyCreds}
              >
                <RefreshCw size={15} />
                {busyCreds ? 'Generating…' : 'Generate New Username & Password'}
              </button>

              <form className="cm-subform" onSubmit={handleSaveCustomCreds}>
                <div className="cm-subform-title">Or set custom shared credentials</div>
                <div className="cm-field-grid">
                  <label className="cm-label">
                    Username
                    <input
                      className="cm-input"
                      value={editUser}
                      onChange={(e) => setEditUser(e.target.value)}
                      minLength={3}
                      required
                    />
                  </label>
                  <label className="cm-label">
                    Password
                    <input
                      className="cm-input"
                      value={editPass}
                      onChange={(e) => setEditPass(e.target.value)}
                      minLength={4}
                      required
                    />
                  </label>
                </div>
                <button type="submit" className="cm-btn cm-btn-secondary" disabled={busyCreds}>
                  Save Custom Login
                </button>
              </form>

              {credsMessage && <div className="cm-status-note">{credsMessage}</div>}
            </div>
          )}

          {tab === 'controls' && (
            <div className="cm-stack">
              <div className="cm-section-label">Board Controls</div>
              <div className="cm-btn-grid">
                <button type="button" className="cm-btn cm-btn-secondary" onClick={onUndo} disabled={game.moves.length === 0}>
                  <Undo2 size={15} /> Undo Move
                </button>
                <button type="button" className="cm-btn cm-btn-secondary" onClick={onFlipBoard}>
                  <FlipVertical2 size={15} /> Flip Board
                </button>
                <button
                  type="button"
                  className="cm-btn cm-btn-secondary"
                  onClick={() => {
                    if (window.confirm('Reset the board to the starting position?')) {
                      onReset();
                    }
                  }}
                >
                  <RotateCcw size={15} /> Reset Board
                </button>
                <button
                  type="button"
                  className="cm-btn cm-btn-primary"
                  onClick={() => {
                    if (window.confirm('Start a new game? Current moves will be cleared.')) {
                      onNewGame({ whiteName, blackName, eventTitle });
                    }
                  }}
                >
                  <PlusSquare size={15} /> New Game
                </button>
              </div>

              <div className="cm-section-label">Chessboard Theme (Instant Switch)</div>
              <div className="cm-theme-picker">
                <button
                  type="button"
                  className={`cm-theme-card ${game.boardTheme === 'lichess' ? 'cm-theme-selected' : ''}`}
                  onClick={() => onSetTheme('lichess')}
                >
                  <span className="cm-swatch cm-swatch-lichess" />
                  <span>
                    <strong>Lichess Classic</strong>
                    <small>Warm wood brown &amp; cream</small>
                  </span>
                </button>
                <button
                  type="button"
                  className={`cm-theme-card ${game.boardTheme === 'chesscom' ? 'cm-theme-selected' : ''}`}
                  onClick={() => onSetTheme('chesscom')}
                >
                  <span className="cm-swatch cm-swatch-chesscom" />
                  <span>
                    <strong>Chess.com Green</strong>
                    <small>Classic tournament green</small>
                  </span>
                </button>
              </div>

              <form
                className="cm-subform"
                onSubmit={(e) => {
                  e.preventDefault();
                  onSaveSettings({ whiteName, blackName, eventTitle });
                }}
              >
                <div className="cm-subform-title">Game Details</div>
                <label className="cm-label">
                  Event / Broadcast Title
                  <input
                    className="cm-input"
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    maxLength={80}
                  />
                </label>
                <div className="cm-field-grid">
                  <label className="cm-label">
                    White Player
                    <input
                      className="cm-input"
                      value={whiteName}
                      onChange={(e) => setWhiteName(e.target.value)}
                      maxLength={48}
                    />
                  </label>
                  <label className="cm-label">
                    Black Player
                    <input
                      className="cm-input"
                      value={blackName}
                      onChange={(e) => setBlackName(e.target.value)}
                      maxLength={48}
                    />
                  </label>
                </div>
                <button type="submit" className="cm-btn cm-btn-secondary">
                  Save Game Details
                </button>
              </form>
            </div>
          )}

          {tab === 'moderation' && (
            <div className="cm-stack">
              <div className="cm-section-label">Chat Management</div>
              <button
                type="button"
                className="cm-btn cm-btn-danger"
                onClick={() => {
                  if (window.confirm('Clear all chat messages for everyone?')) {
                    onClearChat();
                  }
                }}
              >
                <Trash2 size={15} /> Clear All Chat Messages
              </button>

              <div className="cm-section-label">Blocked Participants ({blocked.length})</div>
              {blocked.length === 0 ? (
                <div className="cm-info-box">No participants are currently blocked.</div>
              ) : (
                <div className="cm-blocked-list">
                  {blocked.map((b) => (
                    <div key={b.viewerSessionId} className="cm-blocked-row">
                      <div>
                        <strong>{b.displayName}</strong>
                        <small>{new Date(b.blockedAt).toLocaleString()}</small>
                      </div>
                      <button
                        type="button"
                        className="cm-btn cm-btn-secondary cm-btn-sm"
                        onClick={() => handleUnblockClick(b.viewerSessionId)}
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
