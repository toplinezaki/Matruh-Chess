# Chess Matrouh — Live Chess Broadcasting Platform

**Created by Mohamed Zaki**

A fast, real-time web application for broadcasting live chess games to multiple viewers (designed for sharing directly to a WhatsApp group) with synchronized Stockfish engine analysis, move history review, live chat with individual display names, two chessboard themes, and a dedicated **Mobile Compact Mode**.

## Features

- **Host Authentication & Admin Control**: Secure email + password registration/login (`scrypt` password hashing, HMAC-signed `HttpOnly` sessions). Only the host can move pieces (both White and Black), undo, reset, start a new game, flip the board, and switch themes.
- **One Shared Viewer Account**:
  - One-click automatic username & password generation.
  - Custom username/password editing & regeneration (rotates access and disconnects old sessions).
  - Clear credential viewer with show/hide & copy buttons.
  - **Share on WhatsApp** button (`wa.me`) and **Copy Invitation** button with ready-to-send message containing link, username, and password.
- **Viewer Display Names & Moderated Live Chat**:
  - Viewers enter their own display name once per session after signing in.
  - Real-time chat with timestamps, display names, and clear distinction between Host and Viewer messages.
  - Host can delete messages, clear chat, or block/unblock participants in real time.
- **Interactive Chessboard & Two Themes**:
  - Full legal chess rules via `chess.js` (check, checkmate, stalemate, castling, en passant, pawn promotion).
  - Instant click-to-move and drag-and-drop for the host; strictly read-only for viewers (enforced server-side).
  - Instant switching between **Lichess Classic** and **Chess.com Green** themes without losing the game position.
- **Stockfish Engine Analysis (Server-Side MultiPV 3)**:
  - Runs asynchronously in a separate child process so live move broadcasting is never delayed.
  - Evaluation bar directly below the chessboard with numerical score (`0.00`, `+0.35`, `-1.42`, `M3`).
  - Top 3 recommended moves in standard algebraic notation (SAN) with principal variations.
- **Move History**:
  - Standard algebraic notation pairs with latest move highlighted and turn indicator.
  - Viewers can step backward/forward through previous moves without changing the live board, with a quick **Live** jump button.
- **Mobile Compact Mode**:
  - Dedicated toggle button in the header that fits the chessboard, evaluation bar, best moves, move history, and chat onto a single mobile screen in both portrait and landscape orientations.

## Project Structure

```text
chess-matrouh/
├── package.json          # Server dependencies & scripts
├── server/
│   ├── index.js          # Express + Socket.IO server & REST API
│   ├── config.js         # Environment & secrets management
│   ├── db.js             # SQLite persistence via built-in node:sqlite
│   ├── auth.js           # Password hashing, AES-256-GCM encryption, signed tokens
│   ├── game.js           # Authoritative chess.js game state manager
│   ├── chat.js           # Real-time chat & moderation manager
│   ├── stockfish.js      # Async Stockfish UCI child process (MultiPV 3)
│   └── test-sync.js      # Automated multi-viewer sync & security test suite
└── client/               # Vite + React + TypeScript frontend
    └── src/
        ├── App.tsx
        ├── styles.css
        ├── types.ts
        ├── lib/
        │   ├── api.ts
        │   └── pieces.tsx
        └── components/
            ├── AuthView.tsx
            ├── Chessboard.tsx
            ├── EvalAndEngine.tsx
            ├── MoveHistory.tsx
            ├── LiveChat.tsx
            └── HostPanel.tsx
```

## Requirements

- **Node.js 22.5+** (tested on Node.js 26 LTS; uses built-in `node:sqlite` so no C++ build tools are required).

## Quick Start

```bash
# 1. Install server dependencies
npm install

# 2. Install client dependencies
npm --prefix client install

# 3. Build the production React frontend
npm run build

# 4. Start the server
npm start
```

Then open **http://localhost:3001** in your browser.

1. Click **Host Admin** → **Setup Host Account** to create your host account (email + password).
   - Shared viewer credentials are generated automatically!
2. Click **Host Panel** in the header → **Viewer Access** to view/copy the login, generate new credentials, or click **Share on WhatsApp**.
3. Open an incognito window (or another device on the same network) and log in via **Watch Live** using the shared username & password, then pick a display name.

## Development Mode

Run the backend and frontend dev server in two terminals:

```bash
npm run dev:server   # http://localhost:3001
npm run dev:client   # http://localhost:5173 (proxies /api and /socket.io to 3001)
```

## Environment Variables (Production)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | HTTP & WebSocket port |
| `NODE_ENV` | `development` | Set to `production` to enable secure cookies & proxy trust |
| `PUBLIC_URL` | auto | Your public HTTPS URL (used in WhatsApp invitation links) |
| `SESSION_SECRET` | auto-generated | Secret key for signing auth tokens |
| `ENCRYPTION_KEY` | auto-generated | Key used to encrypt the shared viewer password at rest |
| `ALLOWED_ORIGIN` | `*` | Allowed CORS origin in production |
| `HOST_SETUP_CODE` | empty | Optional code required to register additional host accounts |
| `DB_PATH` | `./data/chess-matrouh.db` | SQLite database file path |
| `STOCKFISH_DEPTH` | `14` | Maximum Stockfish analysis depth |
| `STOCKFISH_MOVETIME_MS` | `700` | Maximum Stockfish time per position in ms |

## Running the Automated Verification Suite

```bash
npm run test:sync
```

This tests host auth, shared viewer credentials, multiple simultaneous viewers, server-side permission blocking, instant move broadcasting, theme switching without resetting, Stockfish evaluation & top 3 moves, real-time chat with display names, host moderation, reconnection sync, and undo.

## Deployment Notes

For production hosting (VPS with Nginx + Let's Encrypt HTTPS, Railway, Render, or Fly.io):

1. Set `NODE_ENV=production`, `PUBLIC_URL=https://your-domain.com`, `SESSION_SECRET`, and `ENCRYPTION_KEY`.
2. Ensure WebSocket upgrades (`Upgrade` / `Connection` headers) are enabled on your reverse proxy for `/socket.io/`.
3. Build with `npm run build` and start with `npm start`.
4. Persist the `./data/` directory (or point `DB_PATH` to a mounted volume).
