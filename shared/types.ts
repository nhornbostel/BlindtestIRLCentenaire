export type MusicGenreId =
  | 'variete_fr'
  | 'retro_chanson'
  | 'pop_intl'
  | 'rock'
  | 'metal'
  | 'rap_hiphop'
  | 'rnb_soul'
  | 'disco_funk'
  | 'electro'
  | 'jazz_blues'
  | 'classique'
  | 'films_series'
  | 'dessins_animes'
  | 'jeux_video'
  | 'reggae'
  | 'latino_soleil'
  | 'country_folk'
  | 'comedies_musicales';

export type DecadeId =
  | '1940s'
  | '1950s'
  | '1960s'
  | '1970s'
  | '1980s'
  | '1990s'
  | '2000s'
  | '2010s'
  | '2020s';

export type ParticipantKind = 'player' | 'team';

export interface Player {
  id: string;
  name: string;
  kind: ParticipantKind;
  age: number; // Primary or average age
  ages?: number[]; // Optional extra ages for teams
  genres: MusicGenreId[];
  decades: DecadeId[]; // Auto-derived from age(s), customizable by GM
  favoriteArtists: string[];
  color: string;
  avatar: string; // Vinyl emoji / icon key
  score: number;
  stats: {
    artistHits: number;
    titleHits: number;
    bothHits: number;
    streak: number;
    bestStreak: number;
  };
}

export interface AppearanceEntry {
  artist: string;
  title: string;
  count: number;
  lastPlayedAt: number;
  appearanceRate: number; // 0..100 (%)
}

export interface AppearanceSnapshot {
  tracks: Record<
    string,
    {
      artist: string;
      title: string;
      count: number;
      lastPlayedAt: number;
    }
  >;
  artists: Record<string, number>;
  franchises?: Record<string, number>;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  year?: number;
  decade: DecadeId;
  genre: MusicGenreId;
  previewUrl: string;
  artworkUrl: string;
  source: 'itunes' | 'deezer' | 'manual';
  targetReason: string; // e.g., "Variété Française • Années 80" or "Artiste favori de Lucas"
  targetPlayerNames?: string[];
  franchiseKey?: string; // Canonical movie/series/game franchise for strict dedup
  previousPlays?: number;
  appearanceRate?: number; // Effective selection probability weight in % (100% = never played)
}

export interface TasteBucketSummary {
  genre: MusicGenreId;
  decade: DecadeId;
  weight: number;
  percentage: number;
  plannedTracks: number;
  playerNames: string[];
}

export interface RoundAward {
  id: string;
  type: 'artist' | 'title' | 'both' | 'missed';
  playerId?: string;
  playerName?: string;
  playerColor?: string;
  playerAvatar?: string;
  pointsAwarded: number;
  timestamp: number;
}

export interface RoundState {
  index: number; // 0-based
  trackId: string;
  artistWinnerId: string | null;
  titleWinnerId: string | null;
  artistPoints: number;
  titlePoints: number;
  bonusPoints: number;
  revealed: boolean;
  hintDecadeRevealed: boolean;
  hintGenreRevealed: boolean;
  isPlaying: boolean;
  audioStartedAt: number | null;
  audioSeekSeq: number; // Increments when GM triggers restart
  lastEvent: RoundAward | null;
}

export interface GameSettings {
  eventTitle: string;
  totalRounds: number;
  infiniteMode: boolean; // When true, keeps generating rounds continuously until GM ends game
  pointsArtist: number;
  pointsTitle: number;
  bonusBoth: number; // Extra bonus if same player gets both (0 by default -> 1+1=2)
  autoRevealOnBothFound: boolean;
  sfxEnabled: boolean;
}

export type GamePhase = 'lobby' | 'generating' | 'playing' | 'finished';

export interface RoomState {
  code: string;
  phase: GamePhase;
  settings: GameSettings;
  players: Player[];
  playlist: Track[]; // Full playlist sent to GM; sanitized for Main Screen when hidden!
  currentRound: RoundState | null;
  tasteBreakdown: TasteBucketSummary[];
  generationProgress?: {
    current: number;
    total: number;
    message: string;
  };
  isBufferingNext?: boolean;
  screenConnected: boolean;
  gmConnected: boolean;
  gmClaimed: boolean;
  volume: number; // 0..1
  createdAt: number;
  appearanceStats: {
    totalPlayedTracks: number;
    recentPlayed: AppearanceEntry[];
    snapshot: AppearanceSnapshot;
  };
}

export interface PublicTrackView {
  id: string;
  previewUrl: string;
  decade?: DecadeId;
  genre?: MusicGenreId;
  // Revealed fields only populated when revealed or specific parts found:
  artist?: string;
  title?: string;
  album?: string;
  year?: number;
  artworkUrl?: string;
  targetReason?: string;
  targetPlayerNames?: string[];
}

export interface MainScreenState extends Omit<RoomState, 'playlist' | 'appearanceStats'> {
  totalTracks: number;
  currentTrack: PublicTrackView | null;
  history: Array<{
    roundIndex: number;
    artist: string;
    title: string;
    year?: number;
    artworkUrl: string;
    artistWinnerName?: string;
    titleWinnerName?: string;
  }>;
}

export interface GenreMeta {
  id: MusicGenreId;
  label: string;
  shortLabel: string;
  emoji: string;
  color: string;
  timeless?: boolean;
}

export const GENRES: GenreMeta[] = [
  { id: 'variete_fr', label: 'Variété & Chanson Française', shortLabel: 'Variété FR', emoji: '🇫🇷', color: '#f0be52' },
  { id: 'retro_chanson', label: 'Rétro, Yéyé & Guinguette (40s-60s)', shortLabel: 'Rétro/Yéyé', emoji: '📻', color: '#fbbf24' },
  { id: 'pop_intl', label: 'Pop & Tubes Internationaux', shortLabel: 'Pop', emoji: '✨', color: '#ff6b8b' },
  { id: 'rock', label: 'Rock & Classic Rock', shortLabel: 'Rock', emoji: '🎸', color: '#ff5a36' },
  { id: 'metal', label: 'Métal & Hard Rock', shortLabel: 'Métal', emoji: '🤘', color: '#94a3b8' },
  { id: 'rap_hiphop', label: 'Rap & Hip-Hop', shortLabel: 'Rap / Hip-Hop', emoji: '🎤', color: '#38bdf8' },
  { id: 'rnb_soul', label: 'R&B & Soul', shortLabel: 'R&B / Soul', emoji: '💜', color: '#e879f9' },
  { id: 'disco_funk', label: 'Disco & Funk', shortLabel: 'Disco / Funk', emoji: '🪩', color: '#c084fc' },
  { id: 'electro', label: 'Électro, House & Techno', shortLabel: 'Électro', emoji: '🎛️', color: '#38d9a9' },
  { id: 'jazz_blues', label: 'Jazz, Blues & Swing', shortLabel: 'Jazz / Blues', emoji: '🎷', color: '#fb923c' },
  { id: 'classique', label: 'Musique Classique & Opéra', shortLabel: 'Classique', emoji: '🎻', color: '#fde68a', timeless: true },
  { id: 'films_series', label: 'Films & Séries TV', shortLabel: 'Films / Séries', emoji: '🎬', color: '#a78bfa' },
  { id: 'dessins_animes', label: 'Dessins Animés, Disney & Anime', shortLabel: 'Disney / Anime', emoji: '🏰', color: '#f472b6' },
  { id: 'jeux_video', label: 'Musiques de Jeux Vidéo', shortLabel: 'Jeux Vidéo', emoji: '🎮', color: '#22d3ee' },
  { id: 'reggae', label: 'Reggae & Dub', shortLabel: 'Reggae', emoji: '🟢', color: '#4ade80' },
  { id: 'latino_soleil', label: 'Latino, Salsa & Soleil', shortLabel: 'Latino / Soleil', emoji: '☀️', color: '#facc15' },
  { id: 'country_folk', label: 'Country & Folk', shortLabel: 'Country / Folk', emoji: '🤠', color: '#d97706' },
  { id: 'comedies_musicales', label: 'Comédies Musicales', shortLabel: 'Comédies Mus.', emoji: '🎭', color: '#fb7185' },
];

export const DECADES: { id: DecadeId; label: string; startYear: number; endYear: number }[] = [
  { id: '1940s', label: 'Années 40', startYear: 1940, endYear: 1949 },
  { id: '1950s', label: 'Années 50', startYear: 1950, endYear: 1959 },
  { id: '1960s', label: 'Années 60', startYear: 1960, endYear: 1969 },
  { id: '1970s', label: 'Années 70', startYear: 1970, endYear: 1979 },
  { id: '1980s', label: 'Années 80', startYear: 1980, endYear: 1989 },
  { id: '1990s', label: 'Années 90', startYear: 1990, endYear: 1999 },
  { id: '2000s', label: 'Années 2000', startYear: 2000, endYear: 2009 },
  { id: '2010s', label: 'Années 2010', startYear: 2010, endYear: 2019 },
  { id: '2020s', label: 'Années 2020', startYear: 2020, endYear: 2029 },
];

export const VINYL_COLORS = [
  '#ff5a36', // Vermilion Jukebox
  '#f0be52', // Brass Gold
  '#38d9a9', // Mint Vinyl
  '#c084fc', // Velvet Violet
  '#38bdf8', // Retro Cyan
  '#fb7185', // Coral Rose
  '#facc15', // Amber Glow
  '#4ade80', // Emerald Sleeve
  '#fb923c', // Sunset Orange
  '#818cf8', // Indigo Groove
];

export const PLAYER_AVATARS = [
  '💿', '🎷', '🎸', '🎺', '🎹', '🎤', '🥁', '🎻', '📻', '🪩', '🌟', '🎩',
];

/**
 * Derive primary musical decades from a person's age (reminiscence bump: ~12 to 32 years old).
 */
export function deriveDecadesFromAge(age: number, referenceYear = new Date().getFullYear()): DecadeId[] {
  const clampedAge = Math.max(5, Math.min(110, Math.round(age)));
  const birthYear = referenceYear - clampedAge;
  const peakStart = birthYear + 12;
  const peakEnd = Math.min(referenceYear, birthYear + 32);

  const matched: DecadeId[] = [];
  for (const d of DECADES) {
    // Check overlap between [peakStart, peakEnd] and [d.startYear, d.endYear]
    if (d.endYear >= peakStart && d.startYear <= peakEnd) {
      matched.push(d.id);
    }
  }

  if (matched.length === 0) {
    if (birthYear < 1940) return ['1940s', '1950s', '1960s'];
    return ['2010s', '2020s'];
  }

  // Keep up to 3 most central decades around age 20
  const idealYear = Math.min(referenceYear, birthYear + 20);
  return matched
    .sort((a, b) => {
      const da = DECADES.find((d) => d.id === a)!;
      const db = DECADES.find((d) => d.id === b)!;
      return Math.abs(da.startYear + 5 - idealYear) - Math.abs(db.startYear + 5 - idealYear);
    })
    .slice(0, 3)
    .sort();
}
