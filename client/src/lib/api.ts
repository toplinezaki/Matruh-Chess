const TOKEN_KEY = 'cm_auth_token';
const VIEWER_SESSION_KEY = 'cm_viewer_session_id';
const VIEWER_NAME_KEY = 'cm_viewer_display_name';
const COMPACT_MODE_KEY = 'cm_mobile_compact_mode';

export function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (!token) {
      sessionStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_KEY);
    } else {
      sessionStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(TOKEN_KEY, token);
    }
  } catch {
    // ignore storage errors
  }
}

export function getViewerSessionId(): string {
  try {
    let id = localStorage.getItem(VIEWER_SESSION_KEY);
    if (!id) {
      id = `vs_${crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)}`;
      localStorage.setItem(VIEWER_SESSION_KEY, id);
    }
    return id;
  } catch {
    return `vs_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  }
}

export function getStoredDisplayName(): string {
  try {
    return sessionStorage.getItem(VIEWER_NAME_KEY) || localStorage.getItem(VIEWER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredDisplayName(name: string) {
  try {
    if (!name) {
      sessionStorage.removeItem(VIEWER_NAME_KEY);
      localStorage.removeItem(VIEWER_NAME_KEY);
    } else {
      sessionStorage.setItem(VIEWER_NAME_KEY, name);
      localStorage.setItem(VIEWER_NAME_KEY, name);
    }
  } catch {
    // ignore
  }
}

export function getStoredCompactMode(): boolean {
  try {
    const saved = localStorage.getItem(COMPACT_MODE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
    return false;
  } catch {
    return false;
  }
}

export function setStoredCompactMode(enabled: boolean) {
  try {
    localStorage.setItem(COMPACT_MODE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export async function apiRequest<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function buildInvitationMessage(url: string, username: string, password: string): string {
  return [
    '♟ *Matruh-Chess — Live Broadcast*',
    'created by : Mohamed zaki',
    '',
    'Watch the live chess game and join the chat:',
    `🔗 Link: ${url}`,
    `👤 Username: ${username}`,
    `🔑 Password: ${password}`,
    '',
    'After signing in, enter your display name to join the live chat!',
  ].join('\n');
}

export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
