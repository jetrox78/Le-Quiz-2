import WebSocket from 'ws';

export interface TwitchChatIncoming {
  twitchUserId: string;
  login: string;
  displayName: string;
  text: string;
}

export interface TwitchIrcClient {
  close: () => void;
}

interface TwitchIrcOptions {
  channelLogin: string;
  botLogin: string;
  accessToken: string;
  onMessage: (msg: TwitchChatIncoming) => void;
  onStatus: (connected: boolean, statusText: string) => void;
}

function parseIrcTags(rawTags: string): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const pair of rawTags.split(';')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const key = pair.slice(0, eq);
    const rawVal = pair.slice(eq + 1);
    tags[key] = rawVal
      .replace(/\\s/g, ' ')
      .replace(/\\:/g, ';')
      .replace(/\\\\/g, '\\')
      .replace(/\\r/g, '')
      .replace(/\\n/g, '');
  }
  return tags;
}

export function createTwitchIrcClient(options: TwitchIrcOptions): TwitchIrcClient {
  const channel = options.channelLogin.toLowerCase().replace(/^#/, '');
  const nick = options.botLogin.toLowerCase();

  let ws: WebSocket | null = null;
  let closedByCaller = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let attempts = 0;

  const connect = () => {
    if (closedByCaller) return;
    options.onStatus(false, `Connexion au chat #${channel}...`);

    const socket = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    ws = socket;

    socket.on('open', () => {
      attempts = 0;
      socket.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      socket.send(`PASS oauth:${options.accessToken}`);
      socket.send(`NICK ${nick}`);
      socket.send(`JOIN #${channel}`);
    });

    socket.on('message', (data) => {
      const raw = data.toString('utf8');
      const lines = raw.split('\r\n');
      for (const line of lines) {
        if (!line) continue;

        if (line.startsWith('PING ')) {
          socket.send(`PONG ${line.slice(5)}`);
          continue;
        }

        if (line.includes(' 366 ') || line.includes(` JOIN #${channel}`)) {
          options.onStatus(true, `Connecté en direct à #${channel}`);
          continue;
        }

        if (line.includes(' NOTICE ') && line.toLowerCase().includes('authentication failed')) {
          options.onStatus(false, 'Authentification Twitch expirée — reconnectez votre compte.');
          closedByCaller = true;
          socket.close();
          return;
        }

        let rest = line;
        let tags: Record<string, string> = {};
        if (rest.startsWith('@')) {
          const spaceIdx = rest.indexOf(' ');
          if (spaceIdx === -1) continue;
          tags = parseIrcTags(rest.slice(1, spaceIdx));
          rest = rest.slice(spaceIdx + 1);
        }

        const privmsgMarker = ` PRIVMSG #${channel} :`;
        const privIdx = rest.indexOf(privmsgMarker);
        if (privIdx === -1) continue;

        const prefix = rest.slice(0, privIdx);
        const text = rest.slice(privIdx + privmsgMarker.length).trim();
        if (!text) continue;

        const bangIdx = prefix.indexOf('!');
        const login = (
          bangIdx > 1 ? prefix.slice(1, bangIdx) : prefix.replace(/^:/, '')
        ).toLowerCase();
        const displayName = (tags['display-name'] || login || 'Viewer').trim();
        const twitchUserId = (tags['user-id'] || login).trim();
        if (!twitchUserId) continue;

        options.onMessage({
          twitchUserId,
          login,
          displayName,
          text,
        });
      }
    });

    socket.on('error', () => {
      if (!closedByCaller) {
        options.onStatus(false, `Erreur de connexion au chat #${channel}`);
      }
    });

    socket.on('close', () => {
      if (closedByCaller) return;
      attempts += 1;
      if (attempts > 5) {
        options.onStatus(false, `Chat #${channel} déconnecté.`);
        return;
      }
      const delayMs = Math.min(12000, 1500 * attempts);
      options.onStatus(false, `Reconnexion au chat #${channel}...`);
      reconnectTimer = setTimeout(connect, delayMs);
    });
  };

  connect();

  return {
    close: () => {
      closedByCaller = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      ws = null;
    },
  };
}

export function parseTwitchQcmChoice(text: string, optionCount: number): number | null {
  const cleaned = text
    .trim()
    .toLowerCase()
    .replace(/^[!/]+/, '')
    .replace(/[).!?:]+$/, '')
    .trim();

  const map: Record<string, number> = {
    a: 0,
    '1': 0,
    b: 1,
    '2': 1,
    c: 2,
    '3': 2,
    d: 3,
    '4': 3,
  };

  const idx = map[cleaned];
  if (idx === undefined || idx >= optionCount) return null;
  return idx;
}

export function parseTwitchFreeAnswer(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const repMatch = trimmed.match(/^!(?:r|rep|reponse|réponse)\s+(.+)$/i);
  if (repMatch?.[1]) {
    return repMatch[1].trim().slice(0, 140) || null;
  }

  if (trimmed.startsWith('!') || trimmed.startsWith('/')) {
    return null;
  }

  return trimmed.slice(0, 140);
}
