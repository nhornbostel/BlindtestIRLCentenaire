import express from 'express';
import http from 'http';
import cors from 'cors';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import { GameManager } from './gameManager.js';
import { searchTracksInteractive } from './musicApi.js';
import type {
  AppearanceSnapshot,
  GameSettings,
  ParticipantKind,
  MusicGenreId,
  DecadeId,
  Player,
  Track,
} from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3001;
const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
});

const gm = new GameManager();

function getLocalLanIp(): string | null {
  const nets = os.networkInterfaces();
  const candidates: string[] = [];
  for (const name of Object.keys(nets)) {
    const list = nets[name];
    if (!list) continue;
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        candidates.push(net.address);
      }
    }
  }
  return (
    candidates.find((ip) => ip.startsWith('192.168.')) ||
    candidates.find((ip) => ip.startsWith('10.')) ||
    candidates[0] ||
    null
  );
}

function broadcastRoom(code: string) {
  const upper = code.toUpperCase();
  const room = gm.getRoom(upper);
  if (!room) return;
  gm.refreshAppearanceStats(upper);
  const screenState = gm.getMainScreenState(upper);
  io.to(`gm:${upper}`).emit('gm:state', room.state);
  if (screenState) {
    io.to(`screen:${upper}`).emit('screen:state', screenState);
  }
}

// REST Endpoints
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: Date.now() });
});

app.get('/api/network-info', (_req, res) => {
  res.json({
    lanIp: getLocalLanIp(),
    serverPort: PORT,
  });
});

app.post('/api/rooms', (req, res) => {
  const title = typeof req.body?.eventTitle === 'string' ? req.body.eventTitle : undefined;
  const room = gm.createRoom(title);
  res.json({ code: room.code, state: room });
});

app.get('/api/rooms/:code', (req, res) => {
  const room = gm.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ error: 'Partie introuvable' });
    return;
  }
  res.json({ exists: true, code: room.state.code, eventTitle: room.state.settings.eventTitle });
});

app.get('/api/music/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  if (!q.trim()) {
    res.json({ tracks: [] });
    return;
  }
  try {
    const tracks = await searchTracksInteractive(q);
    res.json({ tracks });
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: 'Erreur lors de la recherche musicale' });
  }
});

// Serve built client in production mode (for easy online hosting on Render / Railway / Fly.io)
const clientDistPath = path.resolve(__dirname, '../../client');
if (fs.existsSync(path.join(clientDistPath, 'index.html'))) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Socket.IO Real-Time Sync
io.on('connection', (socket) => {
  socket.on(
    'room:join',
    (
      payload: {
        code: string;
        role: 'screen' | 'gm';
        gmToken?: string;
        appearanceSnapshot?: Partial<AppearanceSnapshot>;
      },
      cb?: (res: { ok: boolean; error?: string }) => void
    ) => {
      const code = (payload?.code || '').toUpperCase().trim();
      const role = payload?.role;
      if (!code || (role !== 'screen' && role !== 'gm')) {
        cb?.({ ok: false, error: 'Paramètres invalides' });
        return;
      }

      const result = gm.joinRole(code, role, socket.id, payload?.gmToken);
      if (!result.ok) {
        cb?.({ ok: false, error: result.error });
        return;
      }

      if (role === 'gm' && payload?.appearanceSnapshot) {
        gm.syncAppearanceHistory(code, payload.appearanceSnapshot);
      }

      socket.join(`${role}:${code}`);
      socket.data.roomCode = code;
      socket.data.role = role;

      cb?.({ ok: true });
      broadcastRoom(code);
    }
  );

  // GM Actions (strictly restricted to the authorized GM socket)
  socket.on('gm:updateSettings', (payload: { code: string; patch: Partial<GameSettings> }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.updateSettings(payload.code, payload.patch)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on(
    'gm:addPlayer',
    (payload: {
      code: string;
      player: {
        name: string;
        kind: ParticipantKind;
        age: number;
        ages?: number[];
        genres: MusicGenreId[];
        decades?: DecadeId[];
        favoriteArtists?: string[];
        color?: string;
        avatar?: string;
      };
    }) => {
      if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
      if (gm.addPlayer(payload.code, payload.player)) {
        broadcastRoom(payload.code);
      }
    }
  );

  socket.on(
    'gm:updatePlayer',
    (payload: { code: string; playerId: string; patch: Partial<Player> }) => {
      if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
      if (gm.updatePlayer(payload.code, payload.playerId, payload.patch)) {
        broadcastRoom(payload.code);
      }
    }
  );

  socket.on('gm:removePlayer', (payload: { code: string; playerId: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.removePlayer(payload.code, payload.playerId)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:adjustScore', (payload: { code: string; playerId: string; delta: number }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.adjustScore(payload.code, payload.playerId, payload.delta)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on(
    'gm:startGame',
    async (payload: { code: string; appearanceSnapshot?: Partial<AppearanceSnapshot> }) => {
      if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
      if (payload.appearanceSnapshot) {
        gm.syncAppearanceHistory(payload.code, payload.appearanceSnapshot);
      }
      try {
        await gm.generatePlaylistAndStart(payload.code, () => {
          broadcastRoom(payload.code);
        });
        broadcastRoom(payload.code);
      } catch (err) {
        console.error('Failed to generate playlist:', err);
        gm.backToLobby(payload.code);
        broadcastRoom(payload.code);
      }
    }
  );

  socket.on('gm:resetAppearanceHistory', (payload: { code: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.resetAppearanceHistory(payload.code)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:playback', (payload: { code: string; action: 'play' | 'pause' | 'restart' }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.setPlayback(payload.code, payload.action)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:volume', (payload: { code: string; volume: number }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.setVolume(payload.code, payload.volume)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:revealHint', (payload: { code: string; hint: 'decade' | 'genre' }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.revealHint(payload.code, payload.hint)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on(
    'gm:award',
    (payload: { code: string; playerId: string; kind: 'artist' | 'title' | 'both' }) => {
      if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
      if (gm.awardPoint(payload.code, payload.playerId, payload.kind)) {
        broadcastRoom(payload.code);
      }
    }
  );

  socket.on('gm:undoRound', (payload: { code: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.undoRoundAwards(payload.code)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:revealRound', (payload: { code: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.revealCurrentRound(payload.code)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:nextRound', async (payload: { code: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (
      await gm.nextRound(payload.code, () => {
        broadcastRoom(payload.code);
      })
    ) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:generateExtraTrack', async (payload: { code: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (await gm.generateExtraTrack(payload.code)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:jumpToRound', (payload: { code: string; index: number }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.jumpToRound(payload.code, payload.index)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:finishGame', (payload: { code: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.finishGame(payload.code)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('gm:backToLobby', (payload: { code: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.backToLobby(payload.code)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on(
    'gm:addTrack',
    (payload: { code: string; track: Track; insertNext?: boolean }) => {
      if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
      if (gm.addTrackToPlaylist(payload.code, payload.track, payload.insertNext ?? true)) {
        broadcastRoom(payload.code);
      }
    }
  );

  socket.on('gm:removeTrack', (payload: { code: string; trackId: string }) => {
    if (!gm.isAuthorizedGm(payload.code, socket.id)) return;
    if (gm.removeTrackFromPlaylist(payload.code, payload.trackId)) {
      broadcastRoom(payload.code);
    }
  });

  socket.on('disconnect', () => {
    const affected = gm.leaveSocket(socket.id);
    for (const code of affected) {
      broadcastRoom(code);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLocalLanIp();
  console.log(`\n🎵 Blindtest Rétro Vinyle — Serveur prêt !`);
  console.log(`   Local : http://localhost:${PORT}`);
  if (lanIp) {
    console.log(`   Wi-Fi : http://${lanIp}:${PORT}`);
  }
});
