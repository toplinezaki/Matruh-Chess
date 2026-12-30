const db = require('./db');

const MAX_MESSAGE_LENGTH = 500;
const MAX_DISPLAY_NAME_LENGTH = 32;

function sanitizeDisplayName(name) {
  const cleaned = String(name || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, MAX_DISPLAY_NAME_LENGTH);
  return cleaned;
}

function sanitizeMessage(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

class ChatManager {
  getRecentMessages(limit = 150) {
    const rows = db
      .prepare(`
        SELECT id, sender_name, sender_role, viewer_session_id, text, deleted, created_at
        FROM chat_messages
        WHERE deleted = 0
        ORDER BY id DESC
        LIMIT ?
      `)
      .all(Math.min(Math.max(Number(limit) || 150, 1), 500));

    return rows.reverse().map((r) => ({
      id: r.id,
      senderName: r.sender_name,
      senderRole: r.sender_role,
      viewerSessionId: r.sender_role === 'host' ? null : r.viewer_session_id,
      text: r.text,
      createdAt: r.created_at,
    }));
  }

  addMessage({ senderName, senderRole, viewerSessionId, text }) {
    const cleanText = sanitizeMessage(text);
    if (!cleanText) {
      return { ok: false, error: 'Message cannot be empty.' };
    }
    const cleanName = sanitizeDisplayName(senderName);
    if (!cleanName) {
      return { ok: false, error: 'Display name is required.' };
    }
    const role = senderRole === 'host' ? 'host' : 'viewer';
    const sessionId = role === 'viewer' ? String(viewerSessionId || '') : null;

    if (role === 'viewer' && sessionId && this.isBlocked(sessionId)) {
      return { ok: false, error: 'You have been blocked from participating in this chat.' };
    }

    const createdAt = new Date().toISOString();
    const info = db
      .prepare(`
        INSERT INTO chat_messages (sender_name, sender_role, viewer_session_id, text, deleted, created_at)
        VALUES (?, ?, ?, ?, 0, ?)
      `)
      .run(cleanName, role, sessionId, cleanText, createdAt);

    return {
      ok: true,
      message: {
        id: Number(info.lastInsertRowid),
        senderName: cleanName,
        senderRole: role,
        viewerSessionId: sessionId,
        text: cleanText,
        createdAt,
      },
    };
  }

  deleteMessage(messageId) {
    const id = Number(messageId);
    if (!Number.isInteger(id) || id <= 0) {
      return { ok: false, error: 'Invalid message ID.' };
    }
    const result = db
      .prepare('UPDATE chat_messages SET deleted = 1 WHERE id = ? AND deleted = 0')
      .run(id);
    if (result.changes === 0) {
      return { ok: false, error: 'Message not found or already deleted.' };
    }
    return { ok: true, id };
  }

  clearAllMessages() {
    db.prepare('UPDATE chat_messages SET deleted = 1 WHERE deleted = 0').run();
    return { ok: true };
  }

  isBlocked(viewerSessionId) {
    if (!viewerSessionId) return false;
    const row = db
      .prepare('SELECT id FROM blocked_participants WHERE viewer_session_id = ?')
      .get(String(viewerSessionId));
    return Boolean(row);
  }

  blockParticipant({ viewerSessionId, displayName, reason = '' }) {
    const sid = String(viewerSessionId || '').trim();
    if (!sid) {
      return { ok: false, error: 'Missing participant identifier.' };
    }
    const cleanName = sanitizeDisplayName(displayName) || 'Viewer';
    const cleanReason = String(reason || '').trim().slice(0, 120);
    const blockedAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO blocked_participants (viewer_session_id, display_name, reason, blocked_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(viewer_session_id) DO UPDATE SET
        display_name = excluded.display_name,
        reason = excluded.reason,
        blocked_at = excluded.blocked_at
    `).run(sid, cleanName, cleanReason, blockedAt);

    // Also hide previous messages from the blocked participant for clean moderation
    db.prepare('UPDATE chat_messages SET deleted = 1 WHERE viewer_session_id = ? AND deleted = 0').run(sid);

    return {
      ok: true,
      blocked: {
        viewerSessionId: sid,
        displayName: cleanName,
        reason: cleanReason,
        blockedAt,
      },
    };
  }

  unblockParticipant(viewerSessionId) {
    const sid = String(viewerSessionId || '').trim();
    if (!sid) return { ok: false, error: 'Missing participant identifier.' };
    db.prepare('DELETE FROM blocked_participants WHERE viewer_session_id = ?').run(sid);
    return { ok: true, viewerSessionId: sid };
  }

  getBlockedList() {
    const rows = db
      .prepare('SELECT viewer_session_id, display_name, reason, blocked_at FROM blocked_participants ORDER BY id DESC')
      .all();
    return rows.map((r) => ({
      viewerSessionId: r.viewer_session_id,
      displayName: r.display_name,
      reason: r.reason || '',
      blockedAt: r.blocked_at,
    }));
  }
}

module.exports = {
  ChatManager,
  sanitizeDisplayName,
  sanitizeMessage,
};
