import React, { useState } from 'react';
import { Crown, Eye, Lock, User, Mail, ArrowRight } from 'lucide-react';
import { apiRequest, getViewerSessionId, setStoredToken } from '../lib/api';
import type { UserSession } from '../types';

interface AuthViewProps {
  hasHost: boolean;
  requireHostSetupCode: boolean;
  onAuthenticated: (user: UserSession, token: string) => void;
  notice?: string;
}

export const AuthView: React.FC<AuthViewProps> = ({
  hasHost,
  requireHostSetupCode,
  onAuthenticated,
  notice,
}) => {
  const [mode, setMode] = useState<'viewer' | 'host'>(
    window.location.pathname === '/host' ? 'host' : 'viewer'
  );
  const [hostAction, setHostAction] = useState<'login' | 'register'>(
    hasHost ? 'login' : 'register'
  );

  // Viewer credentials
  const [vUsername, setVUsername] = useState('');
  const [vPassword, setVPassword] = useState('');

  // Host credentials
  const [hEmail, setHEmail] = useState('');
  const [hPassword, setHPassword] = useState('');
  const [hName, setHName] = useState('Mohamed Zaki');
  const [setupCode, setSetupCode] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleViewerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ token: string; user: UserSession }>(
        '/api/auth/viewer/login',
        {
          method: 'POST',
          body: JSON.stringify({
            username: vUsername.trim(),
            password: vPassword.trim(),
            viewerSessionId: getViewerSessionId(),
          }),
        }
      );
      setStoredToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err: any) {
      setError(err.message || 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleHostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const endpoint =
        hostAction === 'register' ? '/api/auth/host/register' : '/api/auth/host/login';
      const body =
        hostAction === 'register'
          ? { email: hEmail.trim(), password: hPassword, displayName: hName.trim(), setupCode }
          : { email: hEmail.trim(), password: hPassword };

      const res = await apiRequest<{ token: string; user: UserSession }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cm-auth-page">
      <div className="cm-auth-card">
        <div className="cm-auth-brand">
          <div className="cm-brand-mark">♞</div>
          <h1 className="cm-auth-title">Matruh-Chess</h1>
          <p className="cm-auth-subtitle">created by : Mohamed zaki</p>
        </div>

        {notice && <div className="cm-auth-notice">{notice}</div>}

        <div className="cm-auth-tabs">
          <button
            type="button"
            className={`cm-auth-tab ${mode === 'viewer' ? 'cm-auth-tab-active' : ''}`}
            onClick={() => {
              setMode('viewer');
              setError('');
            }}
          >
            <Eye size={15} /> Watch Live
          </button>
          <button
            type="button"
            className={`cm-auth-tab ${mode === 'host' ? 'cm-auth-tab-active' : ''}`}
            onClick={() => {
              setMode('host');
              setError('');
            }}
          >
            <Crown size={15} /> Host Admin
          </button>
        </div>

        {mode === 'viewer' ? (
          <form className="cm-auth-form" onSubmit={handleViewerLogin}>
            <p className="cm-auth-help">
              Enter the shared viewer username and password provided by the host to watch the live game and join chat.
            </p>
            <label className="cm-label">
              Shared Username
              <div className="cm-input-icon-wrap">
                <User size={15} />
                <input
                  className="cm-input cm-input-icon"
                  type="text"
                  placeholder="e.g. matrouh1234"
                  value={vUsername}
                  onChange={(e) => setVUsername(e.target.value)}
                  autoComplete="username"
                  required
                />
              </div>
            </label>
            <label className="cm-label">
              Shared Password
              <div className="cm-input-icon-wrap">
                <Lock size={15} />
                <input
                  className="cm-input cm-input-icon"
                  type="password"
                  placeholder="Enter shared password"
                  value={vPassword}
                  onChange={(e) => setVPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
            </label>
            {error && <div className="cm-auth-error">{error}</div>}
            <button type="submit" className="cm-btn cm-btn-primary cm-btn-lg" disabled={busy}>
              {busy ? 'Entering…' : 'Enter Live Broadcast'} <ArrowRight size={16} />
            </button>
          </form>
        ) : (
          <form className="cm-auth-form" onSubmit={handleHostSubmit}>
            {(!hasHost || requireHostSetupCode) && (
              <div className="cm-subtabs">
                <button
                  type="button"
                  className={`cm-subtab ${hostAction === 'login' ? 'cm-subtab-active' : ''}`}
                  onClick={() => setHostAction('login')}
                >
                  Host Login
                </button>
                <button
                  type="button"
                  className={`cm-subtab ${hostAction === 'register' ? 'cm-subtab-active' : ''}`}
                  onClick={() => setHostAction('register')}
                >
                  {hasHost ? 'Register Host' : 'Setup Host Account'}
                </button>
              </div>
            )}

            {hostAction === 'register' && (
              <label className="cm-label">
                Host Display Name
                <div className="cm-input-icon-wrap">
                  <User size={15} />
                  <input
                    className="cm-input cm-input-icon"
                    type="text"
                    value={hName}
                    onChange={(e) => setHName(e.target.value)}
                    required
                  />
                </div>
              </label>
            )}

            <label className="cm-label">
              Email Address
              <div className="cm-input-icon-wrap">
                <Mail size={15} />
                <input
                  className="cm-input cm-input-icon"
                  type="email"
                  placeholder="host@example.com"
                  value={hEmail}
                  onChange={(e) => setHEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>
            </label>

            <label className="cm-label">
              Password
              <div className="cm-input-icon-wrap">
                <Lock size={15} />
                <input
                  className="cm-input cm-input-icon"
                  type="password"
                  placeholder={hostAction === 'register' ? 'At least 6 characters' : 'Enter password'}
                  value={hPassword}
                  onChange={(e) => setHPassword(e.target.value)}
                  autoComplete={hostAction === 'register' ? 'new-password' : 'current-password'}
                  required
                />
              </div>
            </label>

            {hostAction === 'register' && requireHostSetupCode && (
              <label className="cm-label">
                Host Setup Code
                <input
                  className="cm-input"
                  type="password"
                  value={setupCode}
                  onChange={(e) => setSetupCode(e.target.value)}
                  required
                />
              </label>
            )}

            {error && <div className="cm-auth-error">{error}</div>}
            <button type="submit" className="cm-btn cm-btn-primary cm-btn-lg" disabled={busy}>
              {busy
                ? 'Please wait…'
                : hostAction === 'register'
                  ? 'Create Host Account'
                  : 'Sign In as Host'}{' '}
              <ArrowRight size={16} />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
