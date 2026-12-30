import React, { useState, useRef, useEffect } from 'react';
import { Send, Trash2, Ban, Crown, MessageSquare } from 'lucide-react';
import type { ChatMessage } from '../types';

interface LiveChatProps {
  messages: ChatMessage[];
  isHost: boolean;
  isBlocked: boolean;
  displayName: string;
  onSendMessage: (text: string) => Promise<void>;
  onDeleteMessage: (id: number) => void;
  onBlockParticipant: (viewerSessionId: string, displayName: string) => void;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const LiveChat: React.FC<LiveChatProps> = ({
  messages,
  isHost,
  isBlocked,
  displayName,
  onSendMessage,
  onDeleteMessage,
  onBlockParticipant,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending || isBlocked) return;
    setSending(true);
    setError('');
    try {
      await onSendMessage(trimmed);
      setText('');
    } catch (err: any) {
      setError(err?.message || 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="cm-card cm-chat-section" aria-label="Live chat">
      <div className="cm-chat-header">
        <div className="cm-chat-title">
          <MessageSquare size={14} />
          <span>Live Chat</span>
        </div>
        <span className="cm-chat-identity">
          {isHost ? (
            <>
              <Crown size={12} /> Host
            </>
          ) : (
            displayName || 'Viewer'
          )}
        </span>
      </div>

      <div className="cm-chat-messages" ref={listRef}>
        {messages.length === 0 ? (
          <div className="cm-chat-empty">No messages yet. Say hello to everyone watching!</div>
        ) : (
          messages.map((msg) => {
            const fromHost = msg.senderRole === 'host';
            return (
              <div
                key={msg.id}
                className={`cm-chat-msg ${fromHost ? 'cm-chat-msg-host' : ''}`}
              >
                <div className="cm-chat-msg-head">
                  <span className={`cm-chat-sender ${fromHost ? 'cm-sender-host' : ''}`}>
                    {fromHost && <Crown size={11} />}
                    {msg.senderName}
                    {fromHost && <span className="cm-host-tag">HOST</span>}
                  </span>
                  <span className="cm-chat-meta">
                    <span className="cm-chat-time">{formatTime(msg.createdAt)}</span>
                    {isHost && (
                      <span className="cm-mod-actions">
                        <button
                          type="button"
                          className="cm-mod-btn"
                          onClick={() => onDeleteMessage(msg.id)}
                          title="Delete message"
                          aria-label="Delete message"
                        >
                          <Trash2 size={12} />
                        </button>
                        {!fromHost && msg.viewerSessionId && (
                          <button
                            type="button"
                            className="cm-mod-btn cm-mod-ban"
                            onClick={() =>
                              onBlockParticipant(msg.viewerSessionId!, msg.senderName)
                            }
                            title={`Block ${msg.senderName}`}
                            aria-label={`Block ${msg.senderName}`}
                          >
                            <Ban size={12} />
                          </button>
                        )}
                      </span>
                    )}
                  </span>
                </div>
                <div className="cm-chat-text">{msg.text}</div>
              </div>
            );
          })
        )}
      </div>

      {error && <div className="cm-chat-error">{error}</div>}

      {isBlocked ? (
        <div className="cm-chat-blocked">
          You have been blocked from sending messages by the host.
        </div>
      ) : (
        <form className="cm-chat-form" onSubmit={handleSubmit}>
          <input
            type="text"
            className="cm-chat-input"
            placeholder="Write a message…"
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            disabled={sending}
          />
          <button
            type="submit"
            className="cm-chat-send"
            disabled={!text.trim() || sending}
            aria-label="Send message"
          >
            <Send size={15} />
          </button>
        </form>
      )}
    </section>
  );
};
