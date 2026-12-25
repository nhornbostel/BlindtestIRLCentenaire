import crypto from 'crypto';
import type {
  AppearanceSnapshot,
  DecadeId,
  GameSettings,
  MainScreenState,
  MusicGenreId,
  ParticipantKind,
  Player,
  PublicTrackView,
  RoomState,
  RoundAward,
  RoundState,
  Track,
} from '../shared/types.js';
import {
  PLAYER_AVATARS,
  VINYL_COLORS,
  deriveDecadesFromAge,
} from '../shared/types.js';
import { computeTasteBreakdown, DynamicPlaylistSession } from './playlistEngine.js';
import { appearanceStore } from './appearanceStore.js';

const PREFETCH_AHEAD = 3; // Always keep 3 tracks buffered ahead of current round

interface RoundHistoryItem {
  roundIndex: number;
  artist: string;
  title: string;
  year?: number;
  artworkUrl: string;
  artistWinnerName?: string;
  titleWinnerName?: string;
}

interface InternalRoom {
  state: RoomState;
  history: RoundHistoryItem[];
  screenSockets: Set<string>;
  gmSockets: Set<string>;
  gmOwnerToken: string | null;
  countedRounds: Set<string>; // Track IDs already counted in appearanceStore for this game
  dynamicSession: DynamicPlaylistSession | null;
  bufferingPromise: Promise<void> | null;
}

const DEFAULT_SETTINGS: GameSettings = {
  eventTitle: 'Le Grand Blindtest',
  totalRounds: 15,
  infiniteMode: false,
  pointsArtist: 1,
  pointsTitle: 1,
  bonusBoth: 0,
  autoRevealOnBothFound: true,
  sfxEnabled: true,
};

function generateRoomCode(): string {
  // Easy-to-read 4-letter code avoiding ambiguous characters (O/0/I/1)
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class GameManager {
  private rooms = new Map<string, InternalRoom>();

  createRoom(customTitle?: string): RoomState {
    let code = generateRoomCode();
    while (this.rooms.has(code)) {
      code = generateRoomCode();
    }

    const state: RoomState = {
      code,
      phase: 'lobby',
      settings: {
        ...DEFAULT_SETTINGS,
        eventTitle: customTitle?.trim() || DEFAULT_SETTINGS.eventTitle,
      },
      players: [],
      playlist: [],
      currentRound: null,
      tasteBreakdown: [],
      screenConnected: false,
      gmConnected: false,
      gmClaimed: false,
      volume: 0.85,
      createdAt: Date.now(),
      appearanceStats: appearanceStore.getStats(),
    };

    this.rooms.set(code, {
      state,
      history: [],
      screenSockets: new Set(),
      gmSockets: new Set(),
      gmOwnerToken: null,
      countedRounds: new Set(),
      dynamicSession: null,
      bufferingPromise: null,
    });

    return state;
  }

  getRoom(code: string): InternalRoom | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  joinRole(
    code: string,
    role: 'screen' | 'gm',
    socketId: string,
    gmToken?: string
  ): { ok: true; room: InternalRoom } | { ok: false; error: string } {
    const room = this.getRoom(code);
    if (!room) {
      return { ok: false, error: `Aucune partie trouvée avec le code "${code}"` };
    }

    if (role === 'screen') {
      room.screenSockets.add(socketId);
    } else {
      const token = gmToken?.trim() || socketId;
      if (room.gmOwnerToken && room.gmOwnerToken !== token) {
        return {
          ok: false,
          error:
            'Un Maître du Jeu contrôle déjà cette partie. Aucun autre appareil ne peut devenir MJ.',
        };
      }
      if (!room.gmOwnerToken) {
        room.gmOwnerToken = token;
      }
      room.gmSockets.add(socketId);
    }

    room.state.screenConnected = room.screenSockets.size > 0;
    room.state.gmConnected = room.gmSockets.size > 0;
    room.state.gmClaimed = room.gmOwnerToken !== null;
    return { ok: true, room };
  }

  isAuthorizedGm(code: string, socketId: string): boolean {
    const room = this.getRoom(code);
    if (!room) return false;
    return room.gmSockets.has(socketId);
  }

  leaveSocket(socketId: string): string[] {
    const affected: string[] = [];
    for (const [code, room] of this.rooms.entries()) {
      const removedScreen = room.screenSockets.delete(socketId);
      const removedGm = room.gmSockets.delete(socketId);
      if (removedScreen || removedGm) {
        room.state.screenConnected = room.screenSockets.size > 0;
        room.state.gmConnected = room.gmSockets.size > 0;
        affected.push(code);
      }
    }
    return affected;
  }

  getMainScreenState(code: string): MainScreenState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    const s = room.state;

    let currentTrack: PublicTrackView | null = null;
    if (s.currentRound) {
      const track = s.playlist[s.currentRound.index];
      if (track) {
        const revealed = s.currentRound.revealed;
        const artistFound = Boolean(s.currentRound.artistWinnerId);
        const titleFound = Boolean(s.currentRound.titleWinnerId);
        currentTrack = {
          id: track.id,
          previewUrl: track.previewUrl,
          decade: revealed || s.currentRound.hintDecadeRevealed ? track.decade : undefined,
          genre: revealed || s.currentRound.hintGenreRevealed ? track.genre : undefined,
          artist: revealed || artistFound ? track.artist : undefined,
          title: revealed || titleFound ? track.title : undefined,
          album: revealed ? track.album : undefined,
          year: revealed ? track.year : undefined,
          artworkUrl: revealed ? track.artworkUrl : undefined,
          targetReason: revealed ? track.targetReason : undefined,
          targetPlayerNames: revealed ? track.targetPlayerNames : undefined,
        };
      }
    }

    const { playlist, appearanceStats, ...rest } = s;
    const totalTracks = s.settings.infiniteMode
      ? playlist.length
      : Math.max(s.settings.totalRounds, playlist.length);
    return {
      ...rest,
      totalTracks,
      currentTrack,
      history: room.history,
    };
  }

  refreshAppearanceStats(code: string) {
    const room = this.getRoom(code);
    if (!room) return;
    room.state.appearanceStats = appearanceStore.getStats();
  }

  syncAppearanceHistory(code: string, snapshot?: Partial<AppearanceSnapshot> | null): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    appearanceStore.mergeSnapshot(snapshot);
    room.state.appearanceStats = appearanceStore.getStats();
    return room.state;
  }

  resetAppearanceHistory(code: string): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    appearanceStore.reset();
    room.state.appearanceStats = appearanceStore.getStats();
    return room.state;
  }

  private recordRoundAppearance(room: InternalRoom) {
    const round = room.state.currentRound;
    if (!round) return;
    const track = room.state.playlist[round.index];
    if (!track) return;
    if (room.countedRounds.has(track.id)) return;

    room.countedRounds.add(track.id);
    appearanceStore.recordPlay(track.artist, track.title, track.franchiseKey);
    room.state.appearanceStats = appearanceStore.getStats();
  }

  updateSettings(code: string, patch: Partial<GameSettings>): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    room.state.settings = { ...room.state.settings, ...patch };
    room.state.tasteBreakdown = computeTasteBreakdown(
      room.state.players,
      room.state.settings.totalRounds
    );
    return room.state;
  }

  addPlayer(
    code: string,
    input: {
      name: string;
      kind: ParticipantKind;
      age: number;
      ages?: number[];
      genres: MusicGenreId[];
      decades?: DecadeId[];
      favoriteArtists?: string[];
      color?: string;
      avatar?: string;
    }
  ): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;

    const index = room.state.players.length;
    const derivedDecades =
      input.decades && input.decades.length > 0
        ? input.decades
        : input.ages && input.ages.length > 0
          ? Array.from(new Set(input.ages.flatMap((a) => deriveDecadesFromAge(a)))).sort()
          : deriveDecadesFromAge(input.age);

    const player: Player = {
      id: crypto.randomUUID(),
      name: input.name.trim() || `Joueur ${index + 1}`,
      kind: input.kind || 'player',
      age: Math.max(5, Math.min(115, Math.round(input.age || 30))),
      ages: input.ages,
      genres: input.genres.length > 0 ? input.genres : ['variete_fr'],
      decades: derivedDecades,
      favoriteArtists: (input.favoriteArtists || []).map((a) => a.trim()).filter(Boolean),
      color: input.color || VINYL_COLORS[index % VINYL_COLORS.length],
      avatar: input.avatar || PLAYER_AVATARS[index % PLAYER_AVATARS.length],
      score: 0,
      stats: {
        artistHits: 0,
        titleHits: 0,
        bothHits: 0,
        streak: 0,
        bestStreak: 0,
      },
    };

    room.state.players.push(player);
    room.state.tasteBreakdown = computeTasteBreakdown(
      room.state.players,
      room.state.settings.totalRounds
    );
    return room.state;
  }

  updatePlayer(code: string, playerId: string, patch: Partial<Player>): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player) return null;

    if (patch.name !== undefined) player.name = patch.name.trim() || player.name;
    if (patch.kind !== undefined) player.kind = patch.kind;
    if (patch.age !== undefined) player.age = patch.age;
    if (patch.ages !== undefined) player.ages = patch.ages;
    if (patch.genres !== undefined && patch.genres.length > 0) player.genres = patch.genres;
    if (patch.decades !== undefined && patch.decades.length > 0) player.decades = patch.decades;
    if (patch.favoriteArtists !== undefined) player.favoriteArtists = patch.favoriteArtists;
    if (patch.color !== undefined) player.color = patch.color;
    if (patch.avatar !== undefined) player.avatar = patch.avatar;

    room.state.tasteBreakdown = computeTasteBreakdown(
      room.state.players,
      room.state.settings.totalRounds
    );
    return room.state;
  }

  removePlayer(code: string, playerId: string): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    room.state.players = room.state.players.filter((p) => p.id !== playerId);
    room.state.tasteBreakdown = computeTasteBreakdown(
      room.state.players,
      room.state.settings.totalRounds
    );
    return room.state;
  }

  adjustScore(code: string, playerId: string, delta: number): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player) return null;
    player.score = Math.max(0, player.score + delta);
    return room.state;
  }

  async generatePlaylistAndStart(
    code: string,
    onProgress: (state: RoomState) => void
  ): Promise<RoomState | null> {
    const room = this.getRoom(code);
    if (!room) return null;
    if (room.state.players.length === 0) return null;

    const initialCount = room.state.settings.infiniteMode
      ? PREFETCH_AHEAD
      : Math.min(PREFETCH_AHEAD, room.state.settings.totalRounds);

    room.state.phase = 'generating';
    room.state.generationProgress = {
      current: 0,
      total: initialCount,
      message: 'Découverte dynamique en direct sur Deezer & iTunes...',
    };
    onProgress(room.state);

    const breakdown = computeTasteBreakdown(
      room.state.players,
      room.state.settings.totalRounds
    );
    const session = new DynamicPlaylistSession(room.state.players, breakdown);
    room.dynamicSession = session;
    room.state.tasteBreakdown = breakdown;
    room.state.playlist = [];
    room.history = [];
    room.countedRounds.clear();

    // Reset scores & stats for fresh game
    for (const p of room.state.players) {
      p.score = 0;
      p.stats = { artistHits: 0, titleHits: 0, bothHits: 0, streak: 0, bestStreak: 0 };
    }

    // Generate only the first 3 tracks up-front for near-instant game startup!
    for (let i = 0; i < initialCount; i++) {
      room.state.generationProgress = {
        current: i,
        total: initialCount,
        message: `Découverte du vinyle #${i + 1} sur Deezer / iTunes...`,
      };
      onProgress(room.state);

      const track = await session.generateNextTrack();
      if (track) {
        room.state.playlist.push(track);
      }
    }

    room.state.generationProgress = undefined;
    room.state.appearanceStats = appearanceStore.getStats();

    if (room.state.playlist.length > 0) {
      room.state.phase = 'playing';
      room.state.currentRound = this.createRoundState(0, room.state.playlist[0].id);
      // Kick off rolling background prefetch for upcoming rounds
      this.ensureBufferAhead(code, onProgress);
    } else {
      room.state.phase = 'lobby';
      room.state.currentRound = null;
    }

    return room.state;
  }

  /**
   * Keep at least PREFETCH_AHEAD upcoming tracks dynamically generated ahead of the current round.
   * Non-blocking; broadcasts silently whenever new tracks arrive.
   */
  ensureBufferAhead(code: string, onUpdate?: (state: RoomState) => void): Promise<void> {
    const room = this.getRoom(code);
    if (!room || !room.dynamicSession || room.state.phase !== 'playing') {
      return Promise.resolve();
    }
    if (room.bufferingPromise) return room.bufferingPromise;

    const run = async () => {
      try {
        while (room.state.phase === 'playing' && room.dynamicSession && room.state.currentRound) {
          const currentIdx = room.state.currentRound.index;
          const desiredTotal = room.state.settings.infiniteMode
            ? currentIdx + 1 + PREFETCH_AHEAD
            : Math.min(room.state.settings.totalRounds, currentIdx + 1 + PREFETCH_AHEAD);

          if (room.state.playlist.length >= desiredTotal) break;

          room.state.isBufferingNext = true;
          const track = await room.dynamicSession.generateNextTrack();
          if (!track) break;
          if (room.state.phase !== 'playing') break;

          room.state.playlist.push(track);
          onUpdate?.(room.state);
        }
      } finally {
        room.state.isBufferingNext = false;
        room.bufferingPromise = null;
        onUpdate?.(room.state);
      }
    };

    room.bufferingPromise = run();
    return room.bufferingPromise;
  }

  /**
   * Generate one extra dynamic track on demand (GM button in queue tab).
   */
  async generateExtraTrack(code: string): Promise<RoomState | null> {
    const room = this.getRoom(code);
    if (!room || !room.dynamicSession) return null;
    room.state.isBufferingNext = true;
    try {
      const track = await room.dynamicSession.generateNextTrack();
      if (track) {
        room.state.playlist.push(track);
        if (!room.state.settings.infiniteMode && room.state.playlist.length > room.state.settings.totalRounds) {
          room.state.settings.totalRounds = room.state.playlist.length;
        }
      }
      return room.state;
    } finally {
      room.state.isBufferingNext = false;
    }
  }

  private createRoundState(index: number, trackId: string): RoundState {
    return {
      index,
      trackId,
      artistWinnerId: null,
      titleWinnerId: null,
      artistPoints: 0,
      titlePoints: 0,
      bonusPoints: 0,
      revealed: false,
      hintDecadeRevealed: false,
      hintGenreRevealed: false,
      isPlaying: false,
      audioStartedAt: null,
      audioSeekSeq: 0,
      lastEvent: null,
    };
  }

  setPlayback(code: string, action: 'play' | 'pause' | 'restart'): RoomState | null {
    const room = this.getRoom(code);
    if (!room || !room.state.currentRound) return null;
    const round = room.state.currentRound;

    if (action === 'play') {
      round.isPlaying = true;
      round.audioStartedAt = Date.now();
      // Record appearance as soon as the track is played in a round so it immediately decays for future games!
      this.recordRoundAppearance(room);
    } else if (action === 'pause') {
      round.isPlaying = false;
    } else if (action === 'restart') {
      round.isPlaying = true;
      round.audioStartedAt = Date.now();
      round.audioSeekSeq += 1;
      this.recordRoundAppearance(room);
    }
    return room.state;
  }

  setVolume(code: string, volume: number): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    room.state.volume = Math.max(0, Math.min(1, volume));
    return room.state;
  }

  revealHint(code: string, hint: 'decade' | 'genre'): RoomState | null {
    const room = this.getRoom(code);
    if (!room || !room.state.currentRound) return null;
    if (hint === 'decade') room.state.currentRound.hintDecadeRevealed = true;
    if (hint === 'genre') room.state.currentRound.hintGenreRevealed = true;
    return room.state;
  }

  /**
   * Award Artist, Title, or Both to a player for the current round.
   */
  awardPoint(
    code: string,
    playerId: string,
    kind: 'artist' | 'title' | 'both'
  ): RoomState | null {
    const room = this.getRoom(code);
    if (!room || !room.state.currentRound) return null;
    const round = room.state.currentRound;
    const player = room.state.players.find((p) => p.id === playerId);
    if (!player) return null;

    const { pointsArtist, pointsTitle, bonusBoth, autoRevealOnBothFound } = room.state.settings;
    let delta = 0;
    let awardType: RoundAward['type'] = kind;

    if (kind === 'artist') {
      if (round.artistWinnerId) return room.state; // Already awarded
      round.artistWinnerId = player.id;
      round.artistPoints = pointsArtist;
      delta += pointsArtist;
      player.stats.artistHits += 1;
      // Check if same player already had title -> apply bonusBoth
      if (round.titleWinnerId === player.id && bonusBoth > 0 && round.bonusPoints === 0) {
        round.bonusPoints = bonusBoth;
        delta += bonusBoth;
        player.stats.bothHits += 1;
        awardType = 'both';
      }
    } else if (kind === 'title') {
      if (round.titleWinnerId) return room.state;
      round.titleWinnerId = player.id;
      round.titlePoints = pointsTitle;
      delta += pointsTitle;
      player.stats.titleHits += 1;
      if (round.artistWinnerId === player.id && bonusBoth > 0 && round.bonusPoints === 0) {
        round.bonusPoints = bonusBoth;
        delta += bonusBoth;
        player.stats.bothHits += 1;
        awardType = 'both';
      }
    } else if (kind === 'both') {
      const needArtist = !round.artistWinnerId;
      const needTitle = !round.titleWinnerId;
      if (!needArtist && !needTitle) return room.state;

      if (needArtist) {
        round.artistWinnerId = player.id;
        round.artistPoints = pointsArtist;
        delta += pointsArtist;
        player.stats.artistHits += 1;
      }
      if (needTitle) {
        round.titleWinnerId = player.id;
        round.titlePoints = pointsTitle;
        delta += pointsTitle;
        player.stats.titleHits += 1;
      }
      if (round.artistWinnerId === player.id && round.titleWinnerId === player.id) {
        player.stats.bothHits += 1;
        if (bonusBoth > 0 && round.bonusPoints === 0) {
          round.bonusPoints = bonusBoth;
          delta += bonusBoth;
        }
        awardType = 'both';
      } else {
        awardType = needArtist ? 'artist' : 'title';
      }
    }

    if (delta === 0) return room.state;

    player.score += delta;
    player.stats.streak += 1;
    if (player.stats.streak > player.stats.bestStreak) {
      player.stats.bestStreak = player.stats.streak;
    }

    round.lastEvent = {
      id: crypto.randomUUID(),
      type: awardType,
      playerId: player.id,
      playerName: player.name,
      playerColor: player.color,
      playerAvatar: player.avatar,
      pointsAwarded: delta,
      timestamp: Date.now(),
    };

    // Track has been cited in this round -> reduce its future appearance probability
    this.recordRoundAppearance(room);

    // Auto-reveal once both artist & title have been found
    if (autoRevealOnBothFound && round.artistWinnerId && round.titleWinnerId) {
      round.revealed = true;
      this.recordHistory(room);
    }

    return room.state;
  }

  /**
   * Undo awards on the current round (in case of missclick by GM).
   */
  undoRoundAwards(code: string): RoomState | null {
    const room = this.getRoom(code);
    if (!room || !room.state.currentRound) return null;
    const round = room.state.currentRound;

    if (round.artistWinnerId) {
      const p = room.state.players.find((x) => x.id === round.artistWinnerId);
      if (p) {
        p.score = Math.max(0, p.score - round.artistPoints);
        p.stats.artistHits = Math.max(0, p.stats.artistHits - 1);
      }
    }
    if (round.titleWinnerId) {
      const p = room.state.players.find((x) => x.id === round.titleWinnerId);
      if (p) {
        p.score = Math.max(0, p.score - round.titlePoints);
        p.stats.titleHits = Math.max(0, p.stats.titleHits - 1);
      }
    }
    if (round.bonusPoints > 0 && round.artistWinnerId && round.artistWinnerId === round.titleWinnerId) {
      const p = room.state.players.find((x) => x.id === round.artistWinnerId);
      if (p) {
        p.score = Math.max(0, p.score - round.bonusPoints);
        p.stats.bothHits = Math.max(0, p.stats.bothHits - 1);
      }
    }

    round.artistWinnerId = null;
    round.titleWinnerId = null;
    round.artistPoints = 0;
    round.titlePoints = 0;
    round.bonusPoints = 0;
    round.revealed = false;
    round.lastEvent = null;

    // Remove from history if it was recorded
    room.history = room.history.filter((h) => h.roundIndex !== round.index);

    return room.state;
  }

  /**
   * Reveal the track answer on Main Screen (even if nobody found it or only partially found).
   */
  revealCurrentRound(code: string): RoomState | null {
    const room = this.getRoom(code);
    if (!room || !room.state.currentRound) return null;
    const round = room.state.currentRound;
    round.revealed = true;

    if (!round.artistWinnerId && !round.titleWinnerId) {
      round.lastEvent = {
        id: crypto.randomUUID(),
        type: 'missed',
        pointsAwarded: 0,
        timestamp: Date.now(),
      };
      // Reset streaks for everyone since nobody got it
      for (const p of room.state.players) {
        p.stats.streak = 0;
      }
    }

    this.recordRoundAppearance(room);
    this.recordHistory(room);
    return room.state;
  }

  private recordHistory(room: InternalRoom) {
    const round = room.state.currentRound;
    if (!round) return;
    const track = room.state.playlist[round.index];
    if (!track) return;

    const existingIdx = room.history.findIndex((h) => h.roundIndex === round.index);
    const artistWinner = room.state.players.find((p) => p.id === round.artistWinnerId);
    const titleWinner = room.state.players.find((p) => p.id === round.titleWinnerId);

    const item: RoundHistoryItem = {
      roundIndex: round.index,
      artist: track.artist,
      title: track.title,
      year: track.year,
      artworkUrl: track.artworkUrl,
      artistWinnerName: artistWinner?.name,
      titleWinnerName: titleWinner?.name,
    };

    if (existingIdx >= 0) room.history[existingIdx] = item;
    else room.history.unshift(item);
  }

  async nextRound(
    code: string,
    onUpdate?: (state: RoomState) => void
  ): Promise<RoomState | null> {
    const room = this.getRoom(code);
    if (!room || !room.state.currentRound) return null;

    // Count current track if it was played/cited before moving on
    this.recordRoundAppearance(room);

    // Reset streaks of players who didn't score on the round that just ended
    const prevRound = room.state.currentRound;
    for (const p of room.state.players) {
      if (p.id !== prevRound.artistWinnerId && p.id !== prevRound.titleWinnerId) {
        p.stats.streak = 0;
      }
    }

    const nextIdx = prevRound.index + 1;

    // Fixed mode end check
    if (!room.state.settings.infiniteMode && nextIdx >= room.state.settings.totalRounds && nextIdx >= room.state.playlist.length) {
      room.state.phase = 'finished';
      room.state.currentRound = null;
      return room.state;
    }

    // If next track isn't buffered yet, generate it right now!
    if (nextIdx >= room.state.playlist.length && room.dynamicSession) {
      room.state.isBufferingNext = true;
      onUpdate?.(room.state);
      try {
        const fresh = await room.dynamicSession.generateNextTrack();
        if (fresh) {
          room.state.playlist.push(fresh);
        }
      } finally {
        room.state.isBufferingNext = false;
      }
    }

    if (nextIdx >= room.state.playlist.length) {
      room.state.phase = 'finished';
      room.state.currentRound = null;
      return room.state;
    }

    room.state.currentRound = this.createRoundState(nextIdx, room.state.playlist[nextIdx].id);

    // Trigger non-blocking background prefetch to keep upcoming buffer full
    this.ensureBufferAhead(code, onUpdate);
    return room.state;
  }

  jumpToRound(code: string, index: number): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    if (index < 0 || index >= room.state.playlist.length) return null;
    if (room.state.currentRound && (room.state.currentRound.isPlaying || room.state.currentRound.revealed)) {
      this.recordRoundAppearance(room);
    }
    room.state.phase = 'playing';
    room.state.currentRound = this.createRoundState(index, room.state.playlist[index].id);
    return room.state;
  }

  finishGame(code: string): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    if (room.state.currentRound && (room.state.currentRound.isPlaying || room.state.currentRound.revealed)) {
      this.recordRoundAppearance(room);
    }
    room.state.phase = 'finished';
    room.state.currentRound = null;
    return room.state;
  }

  backToLobby(code: string): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    if (room.state.currentRound && (room.state.currentRound.isPlaying || room.state.currentRound.revealed)) {
      this.recordRoundAppearance(room);
    }
    room.state.phase = 'lobby';
    room.state.currentRound = null;
    room.state.tasteBreakdown = computeTasteBreakdown(
      room.state.players,
      room.state.settings.totalRounds
    );
    return room.state;
  }

  addTrackToPlaylist(code: string, track: Track, insertNext = true): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;

    if (insertNext && room.state.currentRound) {
      const insertAt = room.state.currentRound.index + 1;
      room.state.playlist.splice(insertAt, 0, track);
    } else {
      room.state.playlist.push(track);
    }
    room.dynamicSession?.registerExistingTrack(track);
    if (!room.state.settings.infiniteMode && room.state.playlist.length > room.state.settings.totalRounds) {
      room.state.settings.totalRounds = room.state.playlist.length;
    }
    return room.state;
  }

  removeTrackFromPlaylist(code: string, trackId: string): RoomState | null {
    const room = this.getRoom(code);
    if (!room) return null;
    const currentTrackId = room.state.currentRound?.trackId;
    if (trackId === currentTrackId) return room.state; // Don't delete active track directly

    const removedIdx = room.state.playlist.findIndex((t) => t.id === trackId);
    if (removedIdx === -1) return room.state;

    room.state.playlist.splice(removedIdx, 1);
    if (room.state.currentRound && removedIdx < room.state.currentRound.index) {
      room.state.currentRound.index -= 1;
    }
    return room.state;
  }
}
