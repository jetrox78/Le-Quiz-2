import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;
const TICKET_TTL_MS = 30 * 1000;
const MAX_TICKETS = 2000;

export interface TwitchUserProfile {
  id: string;
  login: string;
  displayName: string;
  profileImageUrl: string;
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

export interface TwitchSessionEntry {
  accessToken: string;
  user: TwitchUserProfile;
  expiresAt: number;
}

interface SocketTicketEntry {
  sessionId: string;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthSessions?: Map<string, TwitchSessionEntry>;
  __oauthSocketTickets?: Map<string, SocketTicketEntry>;
};

const pendingStates = (globalStore.__oauthPendingStates ??= new Map());
const sessions = (globalStore.__oauthSessions ??= new Map());
const socketTickets = (globalStore.__oauthSocketTickets ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  return Boolean(originHeader && originHeader === getExpectedOrigin());
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveTwitchSession(
  sessionId: string,
  accessToken: string,
  user: TwitchUserProfile,
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    accessToken,
    user,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getTwitchSession(sessionId: string | undefined): TwitchSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteTwitchSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function createSocketAuthTicket(sessionId: string): string {
  const now = Date.now();
  for (const [key, entry] of socketTickets.entries()) {
    if (entry.expiresAt <= now) socketTickets.delete(key);
  }
  while (socketTickets.size >= MAX_TICKETS) {
    const oldestKey = socketTickets.keys().next().value;
    if (!oldestKey) break;
    socketTickets.delete(oldestKey);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  socketTickets.set(ticket, {
    sessionId,
    expiresAt: now + TICKET_TTL_MS,
  });
  return ticket;
}

export function consumeSocketAuthTicket(ticket: string | undefined): string | null {
  if (!ticket) return null;
  const entry = socketTickets.get(ticket);
  if (!entry) return null;
  socketTickets.delete(ticket);
  if (entry.expiresAt <= Date.now()) return null;
  return entry.sessionId;
}

export function parseCookieHeader(
  cookieHeader: string | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Connexion Twitch annulée ou échouée' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Connexion Twitch réussie ! Cette fenêtre va se fermer automatiquement.'
    : 'Connexion Twitch impossible. Vous pouvez fermer cette fenêtre et réessayer.';

  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <title>Connexion Twitch — Le Quiz</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #090C15; color: #F8FAFC; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      p { max-width: 360px; line-height: 1.5; color: #CBD5E1; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
