export type BoardTheme = 'lichess' | 'chesscom';
export type Orientation = 'w' | 'b';

export interface MoveRecord {
  ply: number;
  moveNumber: number;
  san: string;
  from: string;
  to: string;
  color: 'w' | 'b';
  piece: string;
  captured: string | null;
  promotion: string | null;
  fenAfter: string;
  timestamp: string;
}

export interface GameState {
  fen: string;
  pgn: string;
  turn: 'w' | 'b';
  moves: MoveRecord[];
  lastMove: { from: string; to: string; san: string } | null;
  status: 'active' | 'check' | 'checkmate' | 'stalemate' | 'draw' | 'threefold' | 'insufficient';
  winner: 'w' | 'b' | null;
  isCheck: boolean;
  boardTheme: BoardTheme;
  orientation: Orientation;
  whiteName: string;
  blackName: string;
  whitePhoto: string;
  blackPhoto: string;
  eventTitle: string;
  version: number;
  updatedAt: string;
}

export interface BestMove {
  rank: number;
  uci: string;
  san: string;
  lineSan: string[];
  scoreCp: number | null;
  mate: number | null;
  displayScore: string;
  depth: number;
}

export interface EngineAnalysis {
  fen: string;
  scoreCp: number | null;
  mate: number | null;
  displayScore: string;
  whitePercent: number;
  depth: number;
  bestMoves: BestMove[];
  analyzing: boolean;
  engineName: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: number;
  senderName: string;
  senderRole: 'host' | 'viewer';
  viewerSessionId: string | null;
  text: string;
  createdAt: string;
}

export interface PresenceInfo {
  viewerCount: number;
  connectionsCount: number;
  hostOnline: boolean;
  activeViewers: Array<{ viewerSessionId: string; displayName: string }>;
}

export interface UserSession {
  role: 'host' | 'viewer';
  userId?: number;
  email?: string;
  displayName?: string;
  viewerSessionId?: string;
  credVersion?: number;
  blocked?: boolean;
}

export interface SharedCredentials {
  username: string;
  password: string;
  version: number;
  updatedAt: string;
}

export interface BlockedParticipant {
  viewerSessionId: string;
  displayName: string;
  reason: string;
  blockedAt: string;
}
