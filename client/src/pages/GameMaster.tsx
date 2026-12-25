import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Eye,
  Undo2,
  UserPlus,
  Trash2,
  Sparkles,
  Search,
  Volume2,
  Monitor,
  Trophy,
  ListMusic,
  Sliders,
  Plus,
  Check,
  Mic2,
  Music2,
  Star,
  Calendar,
  Wifi,
  Users,
  ArrowLeft,
  History,
  RefreshCw,
} from 'lucide-react';
import {
  DECADES,
  GENRES,
  PLAYER_AVATARS,
  VINYL_COLORS,
  deriveDecadesFromAge,
  type AppearanceSnapshot,
  type DecadeId,
  type MusicGenreId,
  type ParticipantKind,
  type RoomState,
  type Track,
} from '@shared/types';
import { getSocket } from '../lib/socket';
import { TasteBreakdown } from '../components/TasteBreakdown';

interface GameMasterProps {
  code: string;
  onNavigate: (path: string) => void;
}

function getOrCreateGmToken(): string {
  const storageKey = 'blindtest_gm_device_token';
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing) return existing;
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `gm-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(storageKey, created);
    return created;
  } catch {
    return `gm-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

const APPEARANCE_STORAGE_KEY = 'blindtest_appearance_history_v1';

function loadAppearanceSnapshot(): Partial<AppearanceSnapshot> | undefined {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return undefined;
    return JSON.parse(raw) as Partial<AppearanceSnapshot>;
  } catch {
    return undefined;
  }
}

function saveAppearanceSnapshot(snapshot?: AppearanceSnapshot) {
  if (!snapshot) return;
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export const GameMaster: React.FC<GameMasterProps> = ({ code, onNavigate }) => {
  const [state, setState] = useState<RoomState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAppearanceList, setShowAppearanceList] = useState(false);

  // Add player form state
  const [kind, setKind] = useState<ParticipantKind>('player');
  const [name, setName] = useState('');
  const [ageInput, setAgeInput] = useState('35');
  const [selectedGenres, setSelectedGenres] = useState<MusicGenreId[]>(['variete_fr']);
  const [selectedDecades, setSelectedDecades] = useState<DecadeId[]>(deriveDecadesFromAge(35));
  const [decadesCustomized, setDecadesCustomized] = useState(false);
  const [favArtistsInput, setFavArtistsInput] = useState('');
  const [selectedColor, setSelectedColor] = useState(VINYL_COLORS[0]);
  const [selectedAvatar, setSelectedAvatar] = useState(PLAYER_AVATARS[0]);

  // Playing phase tabs
  const [activeTab, setActiveTab] = useState<'control' | 'queue' | 'scores'>('control');

  // Manual search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [previewPlayingId, setPreviewPlayingId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Connect to room as GM (locked to the first device that claims the GM seat)
  useEffect(() => {
    const socket = getSocket();
    const gmToken = getOrCreateGmToken();

    const join = () => {
      socket.emit(
        'room:join',
        { code, role: 'gm', gmToken, appearanceSnapshot: loadAppearanceSnapshot() },
        (res: { ok: boolean; error?: string }) => {
          if (!res.ok) setError(res.error || 'Partie introuvable');
          else setError(null);
        }
      );
    };

    const handleState = (next: RoomState) => {
      setState(next);
      if (next.appearanceStats?.snapshot) {
        saveAppearanceSnapshot(next.appearanceStats.snapshot);
      }
    };

    socket.on('gm:state', handleState);
    socket.on('connect', join);
    if (socket.connected) join();

    return () => {
      socket.off('gm:state', handleState);
      socket.off('connect', join);
    };
  }, [code]);

  // Update default color/avatar when player count grows
  useEffect(() => {
    if (!state) return;
    const idx = state.players.length;
    setSelectedColor(VINYL_COLORS[idx % VINYL_COLORS.length]);
    setSelectedAvatar(PLAYER_AVATARS[idx % PLAYER_AVATARS.length]);
  }, [state?.players.length]);

  // Parse age(s) and auto-update decades unless user manually customized them
  const handleAgeChange = (val: string) => {
    setAgeInput(val);
    if (decadesCustomized) return;
    const nums = val
      .split(/[,;/\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n) && n >= 5 && n <= 115);
    if (nums.length > 0) {
      const derived = Array.from(new Set(nums.flatMap((a) => deriveDecadesFromAge(a)))).sort();
      setSelectedDecades(derived);
    }
  };

  const toggleGenre = (id: MusicGenreId) => {
    setSelectedGenres((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((g) => g !== id)
          : prev
        : [...prev, id]
    );
  };

  const toggleDecade = (id: DecadeId) => {
    setDecadesCustomized(true);
    setSelectedDecades((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((d) => d !== id)
          : prev
        : [...prev, id].sort()
    );
  };

  const handleAddPlayer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const nums = ageInput
      .split(/[,;/\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n) && n >= 5 && n <= 115);
    const primaryAge = nums.length > 0 ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : 35;
    const favs = favArtistsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    getSocket().emit('gm:addPlayer', {
      code,
      player: {
        name: name.trim(),
        kind,
        age: primaryAge,
        ages: nums.length > 1 ? nums : undefined,
        genres: selectedGenres,
        decades: selectedDecades,
        favoriteArtists: favs,
        color: selectedColor,
        avatar: selectedAvatar,
      },
    });

    setName('');
    setFavArtistsInput('');
    setDecadesCustomized(false);
    setSelectedDecades(deriveDecadesFromAge(35));
    setAgeInput('35');
  };

  const addDemoPlayers = () => {
    const demo = [
      { name: 'Mamie Simone', kind: 'player' as const, age: 82, genres: ['retro_chanson' as const, 'variete_fr' as const], decades: ['1950s' as const, '1960s' as const], favoriteArtists: ['Édith Piaf'] },
      { name: 'Oncle Patrick', kind: 'player' as const, age: 58, genres: ['variete_fr' as const, 'rock' as const], decades: ['1980s' as const], favoriteArtists: ['Jean-Jacques Goldman'] },
      { name: 'Sophie', kind: 'player' as const, age: 44, genres: ['variete_fr' as const, 'disco_funk' as const], decades: ['1980s' as const, '1990s' as const], favoriteArtists: [] },
      { name: 'Lucas', kind: 'player' as const, age: 23, genres: ['metal' as const], decades: ['1990s' as const, '2000s' as const], favoriteArtists: ['Metallica'] },
    ];
    const socket = getSocket();
    demo.forEach((p, idx) => {
      socket.emit('gm:addPlayer', {
        code,
        player: {
          ...p,
          color: VINYL_COLORS[(idx + (state?.players.length || 0)) % VINYL_COLORS.length],
          avatar: PLAYER_AVATARS[(idx + (state?.players.length || 0)) % PLAYER_AVATARS.length],
        },
      });
    });
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(searchQuery.trim())}`);
      if (res.ok) {
        const data = (await res.json()) as { tracks: Track[] };
        setSearchResults(data.tracks || []);
      }
    } finally {
      setSearching(false);
    }
  };

  const toggleLocalPreview = (track: Track) => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (previewPlayingId === track.id) {
      el.pause();
      setPreviewPlayingId(null);
    } else {
      el.src = track.previewUrl;
      el.play().catch(() => {});
      setPreviewPlayingId(track.id);
    }
  };

  if (error) {
    const isLocked = error.includes('déjà');
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="jukebox-card rounded-3xl p-8 max-w-md text-center">
          <p className="text-4xl mb-3">{isLocked ? '🔒' : '🎛️'}</p>
          <h1 className="font-display text-2xl font-bold text-cream-50 mb-2">
            {isLocked ? 'Maître du Jeu verrouillé' : 'Partie introuvable'}
          </h1>
          <p className="text-cream-300/80 text-sm mb-6">{error}</p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
            {isLocked && (
              <button
                onClick={() => onNavigate(`/screen/${code}`)}
                className="px-5 py-2.5 rounded-xl bg-vinyl-900 border border-brass-400/40 text-cream-100 font-bold"
              >
                Voir l’Écran Principal
              </button>
            )}
            <button
              onClick={() => onNavigate('/')}
              className="px-5 py-2.5 rounded-xl bg-brass-400 text-vinyl-950 font-bold"
            >
              Retour à l’accueil
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center text-brass-300 font-mono text-sm">
        Connexion à la console Maître du Jeu...
      </div>
    );
  }

  const socket = getSocket();
  const round = state.currentRound;
  const currentTrack = round ? state.playlist[round.index] : null;
  const artistWinner = state.players.find((p) => p.id === round?.artistWinnerId);
  const titleWinner = state.players.find((p) => p.id === round?.titleWinnerId);
  const sortedPlayers = [...state.players].sort((a, b) => b.score - a.score);

  return (
    <div className="min-h-screen pb-12 px-3 sm:px-6 pt-4 max-w-5xl mx-auto">
      <audio ref={previewAudioRef} onEnded={() => setPreviewPlayingId(null)} />

      {/* Top Sticky Header */}
      <header className="jukebox-card rounded-2xl px-4 py-3 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="px-3 py-1.5 rounded-xl bg-vinyl-950 border border-brass-400/40 font-mono text-base font-black text-brass-300 tracking-widest">
            {state.code}
          </div>
          <div>
            <p className="text-xs font-mono uppercase tracking-wider text-jukebox-coral font-bold">
              Maître du Jeu
            </p>
            <div className="flex items-center gap-2 text-xs text-cream-300/75">
              <Wifi className={`w-3.5 h-3.5 ${state.screenConnected ? 'text-jukebox-mint' : 'text-jukebox-coral'}`} />
              {state.screenConnected ? 'Écran Principal connecté' : 'Écran Principal non connecté'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={`/screen/${state.code}`}
            target="_blank"
            rel="noreferrer"
            className="px-3 py-2 rounded-xl bg-vinyl-900 border border-brass-400/30 hover:border-brass-400 text-xs font-semibold text-cream-100 flex items-center gap-1.5 transition"
          >
            <Monitor className="w-3.5 h-3.5 text-brass-300" />
            Écran TV
          </a>

          {state.phase === 'playing' && (
            <button
              onClick={() => socket.emit('gm:finishGame', { code })}
              className="px-3 py-2 rounded-xl bg-brass-500/20 border border-brass-400/40 text-xs font-semibold text-brass-300 hover:bg-brass-500/30 transition flex items-center gap-1.5"
            >
              <Trophy className="w-3.5 h-3.5" />
              Podium
            </button>
          )}
        </div>
      </header>

      {/* ===================== PHASE: LOBBY (INTRO & PROFILAGE) ===================== */}
      {state.phase === 'lobby' && (
        <div className="space-y-6">
          {/* Add Player / Team Form */}
          <form onSubmit={handleAddPlayer} className="jukebox-card rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <UserPlus className="w-5 h-5 text-brass-300" />
                <h2 className="font-display text-xl sm:text-2xl font-bold text-cream-50">
                  Introduire un Joueur ou une Équipe
                </h2>
              </div>
              {state.players.length === 0 && (
                <button
                  type="button"
                  onClick={addDemoPlayers}
                  className="text-xs font-mono px-3 py-1.5 rounded-lg bg-vinyl-900 border border-brass-400/30 text-brass-300 hover:bg-vinyl-800 transition"
                >
                  + Charger exemple multi-générations
                </button>
              )}
            </div>

            {/* Kind toggle + Name + Age */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-mono uppercase tracking-wider text-cream-300/75 mb-1.5">
                  Type
                </label>
                <div className="grid grid-cols-2 rounded-xl bg-vinyl-950 p-1 border border-brass-400/20">
                  <button
                    type="button"
                    onClick={() => setKind('player')}
                    className={`py-2 rounded-lg text-xs font-bold transition ${
                      kind === 'player' ? 'bg-brass-400 text-vinyl-950' : 'text-cream-300'
                    }`}
                  >
                    Joueur
                  </button>
                  <button
                    type="button"
                    onClick={() => setKind('team')}
                    className={`py-2 rounded-lg text-xs font-bold transition ${
                      kind === 'team' ? 'bg-brass-400 text-vinyl-950' : 'text-cream-300'
                    }`}
                  >
                    Équipe
                  </button>
                </div>
              </div>

              <div className="sm:col-span-6">
                <label className="block text-[11px] font-mono uppercase tracking-wider text-cream-300/75 mb-1.5">
                  Prénom / Nom de l’équipe
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={kind === 'team' ? 'Ex: Les Vinyles d’Or' : 'Ex: Mamie Simone, Lucas...'}
                  className="w-full rounded-xl bg-vinyl-950 border border-brass-400/25 px-3.5 py-2.5 text-cream-50 focus:outline-none focus:border-brass-400"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-mono uppercase tracking-wider text-cream-300/75 mb-1.5">
                  {kind === 'team' ? 'Âge(s) (ex: 25, 62)' : 'Âge'}
                </label>
                <input
                  type="text"
                  value={ageInput}
                  onChange={(e) => handleAgeChange(e.target.value)}
                  placeholder={kind === 'team' ? '25, 58' : '42'}
                  className="w-full rounded-xl bg-vinyl-950 border border-brass-400/25 px-3.5 py-2.5 font-mono text-cream-50 focus:outline-none focus:border-brass-400"
                />
              </div>
            </div>

            {/* Musical Genres Multi-Select */}
            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-cream-300/75 mb-2">
                Goûts musicaux (un ou plusieurs choix)
              </label>
              <div className="flex flex-wrap gap-2">
                {GENRES.map((g) => {
                  const active = selectedGenres.includes(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => toggleGenre(g.id)}
                      className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition flex items-center gap-1.5 ${
                        active
                          ? 'text-vinyl-950 shadow-md scale-[1.02]'
                          : 'bg-vinyl-950/80 border-brass-400/20 text-cream-200 hover:border-brass-400/50'
                      }`}
                      style={
                        active
                          ? { backgroundColor: g.color, borderColor: g.color }
                          : undefined
                      }
                    >
                      <span>{g.emoji}</span>
                      <span>{g.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Auto-derived Decades (customizable) */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-[11px] font-mono uppercase tracking-wider text-cream-300/75">
                  Décennies ciblées <span className="text-brass-300/80">(calculées selon l’âge, ajustables)</span>
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DECADES.map((d) => {
                  const active = selectedDecades.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleDecade(d.id)}
                      className={`px-2.5 py-1.5 rounded-lg font-mono text-xs font-bold border transition ${
                        active
                          ? 'bg-brass-400/25 border-brass-400 text-brass-300'
                          : 'bg-vinyl-950/70 border-brass-400/15 text-cream-300/55 hover:text-cream-200'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Favorite Artists + Color/Avatar */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end">
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-mono uppercase tracking-wider text-cream-300/75 mb-1.5">
                  Artiste(s) favori(s) <span className="opacity-60">(optionnel, séparés par virgule)</span>
                </label>
                <input
                  type="text"
                  value={favArtistsInput}
                  onChange={(e) => setFavArtistsInput(e.target.value)}
                  placeholder="Ex: Johnny Hallyday, Queen, Mylène Farmer..."
                  className="w-full rounded-xl bg-vinyl-950 border border-brass-400/25 px-3.5 py-2.5 text-sm text-cream-50 focus:outline-none focus:border-brass-400"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-mono uppercase tracking-wider text-cream-300/75 mb-1.5">
                  Couleur & Icône
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {VINYL_COLORS.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setSelectedColor(c)}
                      className={`w-6 h-6 rounded-full border-2 transition ${
                        selectedColor === c ? 'border-cream-50 scale-110' : 'border-transparent opacity-70'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <select
                    value={selectedAvatar}
                    onChange={(e) => setSelectedAvatar(e.target.value)}
                    className="ml-1 bg-vinyl-950 border border-brass-400/25 rounded-lg px-1.5 py-1 text-base"
                  >
                    {PLAYER_AVATARS.map((av) => (
                      <option key={av} value={av}>
                        {av}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 rounded-xl bg-brass-400 hover:bg-brass-300 text-vinyl-950 font-bold text-sm transition flex items-center justify-center gap-1.5 shadow-lg"
                >
                  <Plus className="w-4 h-4" />
                  Ajouter
                </button>
              </div>
            </div>
          </form>

          {/* Registered Players List */}
          <div className="jukebox-card rounded-3xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-xl font-bold text-cream-50 flex items-center gap-2">
                <Users className="w-5 h-5 text-brass-300" />
                Joueurs inscrits ({state.players.length})
              </h3>
            </div>

            {state.players.length === 0 ? (
              <p className="text-sm text-cream-300/60 py-4 text-center">
                Ajoutez au moins un joueur ou une équipe ci-dessus pour calculer la playlist ciblée.
              </p>
            ) : (
              <div className="space-y-2.5">
                {state.players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-vinyl-950/75 border border-brass-400/15"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center text-xl shrink-0"
                        style={{ backgroundColor: `${p.color}33`, border: `2px solid ${p.color}` }}
                      >
                        {p.avatar}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-cream-50 truncate">{p.name}</span>
                          <span className="font-mono text-xs text-brass-300">
                            {p.kind === 'team' ? `Équipe (~${p.age} ans)` : `${p.age} ans`}
                          </span>
                        </div>
                        <p className="text-xs text-cream-300/75 truncate">
                          {p.genres.map((g) => GENRES.find((x) => x.id === g)?.shortLabel).join(', ')} •{' '}
                          {p.decades.map((d) => DECADES.find((x) => x.id === d)?.label).join(', ')}
                          {p.favoriteArtists.length > 0 && ` • ★ ${p.favoriteArtists.join(', ')}`}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => socket.emit('gm:removePlayer', { code, playerId: p.id })}
                      className="p-2 rounded-lg text-cream-300/60 hover:text-jukebox-coral hover:bg-jukebox-coral/10 transition shrink-0"
                      title="Retirer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Proportional Breakdown Preview */}
          {state.tasteBreakdown.length > 0 && (
            <div className="jukebox-card rounded-3xl p-5 sm:p-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display text-xl font-bold text-cream-50 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-brass-300" />
                  Dosage Proportionnel de la Playlist
                </h3>
                <span className="font-mono text-xs text-brass-300">
                  {state.settings.infiniteMode
                    ? '∞ Mode Infini'
                    : `${state.settings.totalRounds} titres`}
                </span>
              </div>
              <TasteBreakdown
                buckets={state.tasteBreakdown}
                compact
                infiniteMode={state.settings.infiniteMode}
              />
            </div>
          )}

          {/* Game Settings + Launch Button */}
          <div className="jukebox-card rounded-3xl p-5 sm:p-6 space-y-4">
            <h3 className="font-display text-xl font-bold text-cream-50 flex items-center gap-2">
              <Sliders className="w-5 h-5 text-brass-300" />
              Paramètres de la Partie
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-mono uppercase text-cream-300/70 mb-1">
                  Manches
                </label>
                <select
                  value={state.settings.infiniteMode ? 'infinite' : String(state.settings.totalRounds)}
                  onChange={(e) => {
                    if (e.target.value === 'infinite') {
                      socket.emit('gm:updateSettings', {
                        code,
                        patch: { infiniteMode: true },
                      });
                    } else {
                      socket.emit('gm:updateSettings', {
                        code,
                        patch: { infiniteMode: false, totalRounds: Number(e.target.value) },
                      });
                    }
                  }}
                  className="w-full rounded-xl bg-vinyl-950 border border-brass-400/25 px-3 py-2 font-mono text-sm text-cream-50"
                >
                  <option value="infinite">∞ Infini (en continu)</option>
                  {[6, 10, 12, 15, 20, 25, 30].map((n) => (
                    <option key={n} value={n}>
                      {n} titres
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-cream-300/70 mb-1">
                  Pt Artiste
                </label>
                <select
                  value={state.settings.pointsArtist}
                  onChange={(e) =>
                    socket.emit('gm:updateSettings', {
                      code,
                      patch: { pointsArtist: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-xl bg-vinyl-950 border border-brass-400/25 px-3 py-2 font-mono text-sm text-cream-50"
                >
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      +{n} pt{n > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-cream-300/70 mb-1">
                  Pt Titre
                </label>
                <select
                  value={state.settings.pointsTitle}
                  onChange={(e) =>
                    socket.emit('gm:updateSettings', {
                      code,
                      patch: { pointsTitle: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-xl bg-vinyl-950 border border-brass-400/25 px-3 py-2 font-mono text-sm text-cream-50"
                >
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      +{n} pt{n > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-cream-300/70 mb-1">
                  Bonus Doublé
                </label>
                <select
                  value={state.settings.bonusBoth}
                  onChange={(e) =>
                    socket.emit('gm:updateSettings', {
                      code,
                      patch: { bonusBoth: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-xl bg-vinyl-950 border border-brass-400/25 px-3 py-2 font-mono text-sm text-cream-50"
                >
                  <option value={0}>Aucun (1+1=2)</option>
                  <option value={1}>+1 bonus (total 3)</option>
                  <option value={2}>+2 bonus (total 4)</option>
                </select>
              </div>
            </div>

            {/* Track Appearance Rate / Play History Card */}
            <div className="rounded-2xl bg-vinyl-950/75 border border-brass-400/20 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs sm:text-sm text-cream-200">
                  <History className="w-4 h-4 text-brass-300 shrink-0" />
                  <span>
                    <strong>{state.appearanceStats?.totalPlayedTracks ?? 0}</strong>{' '}
                    {(state.appearanceStats?.totalPlayedTracks ?? 0) > 1
                      ? 'musiques déjà citées'
                      : 'musique déjà citée'}{' '}
                    <span className="text-cream-300/65">
                      (priorité stricte aux inédits, probabilité réduite ×0,15 par passage)
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {(state.appearanceStats?.totalPlayedTracks ?? 0) > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowAppearanceList((v) => !v)}
                        className="text-xs font-mono px-2.5 py-1 rounded-lg bg-vinyl-900 border border-brass-400/25 text-brass-300 hover:bg-vinyl-800 transition"
                      >
                        {showAppearanceList ? 'Masquer' : 'Voir taux'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          saveAppearanceSnapshot({ tracks: {}, artists: {}, franchises: {} });
                          socket.emit('gm:resetAppearanceHistory', { code });
                          setShowAppearanceList(false);
                        }}
                        className="text-xs font-mono px-2.5 py-1 rounded-lg bg-jukebox-coral/15 border border-jukebox-coral/35 text-jukebox-coral hover:bg-jukebox-coral/25 transition flex items-center gap-1"
                        title="Remet toutes les musiques à 100% de taux d'apparition"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Réinitialiser
                      </button>
                    </>
                  )}
                </div>
              </div>

              {showAppearanceList && (state.appearanceStats?.recentPlayed?.length ?? 0) > 0 && (
                <div className="max-h-44 overflow-y-auto space-y-1.5 pt-2 border-t border-brass-400/15 pr-1">
                  {state.appearanceStats.recentPlayed.map((entry) => (
                    <div
                      key={`${entry.artist}-${entry.title}`}
                      className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-vinyl-900/80"
                    >
                      <span className="truncate text-cream-100">
                        <strong>{entry.artist}</strong> — {entry.title}
                      </span>
                      <span className="font-mono shrink-0 text-[11px] text-brass-300">
                        {entry.count}× • taux {entry.appearanceRate}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              disabled={state.players.length === 0}
              onClick={() =>
                socket.emit('gm:startGame', {
                  code,
                  appearanceSnapshot: loadAppearanceSnapshot(),
                })
              }
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-brass-500 via-brass-400 to-jukebox-coral text-vinyl-950 font-extrabold text-base sm:text-lg shadow-[0_12px_36px_rgba(240,190,82,0.3)] hover:brightness-110 transition disabled:opacity-40 flex items-center justify-center gap-2"
            >
              <Sparkles className="w-5 h-5" />
              Générer la Playlist Ciblée & Lancer le Blindtest
            </button>
          </div>
        </div>
      )}

      {/* ===================== PHASE: GENERATING ===================== */}
      {state.phase === 'generating' && (
        <div className="jukebox-card rounded-3xl p-10 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-full vinyl-grooves spin-vinyl border-2 border-brass-400" />
          <h2 className="font-display text-2xl font-bold brass-text">
            Préparation des extraits 30s...
          </h2>
          <p className="font-mono text-sm text-cream-200">
            {state.generationProgress?.message || 'Recherche des morceaux...'}
          </p>
          {state.generationProgress && (
            <p className="font-mono text-xs text-brass-300">
              {state.generationProgress.current} / {state.generationProgress.total}
            </p>
          )}
        </div>
      )}

      {/* ===================== PHASE: PLAYING (CONSOLE MJ) ===================== */}
      {state.phase === 'playing' && round && currentTrack && (
        <div className="space-y-4">
          {/* Sub-navigation tabs */}
          <div className="grid grid-cols-3 gap-2 bg-vinyl-900/80 p-1.5 rounded-2xl border border-brass-400/20">
            <button
              onClick={() => setActiveTab('control')}
              className={`py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'control' ? 'bg-brass-400 text-vinyl-950' : 'text-cream-300'
              }`}
            >
              <Sliders className="w-4 h-4" />
              {state.settings.infiniteMode
                ? `Manche #${round.index + 1} (∞)`
                : `Manche ${round.index + 1}/${Math.max(state.settings.totalRounds, state.playlist.length)}`}
            </button>
            <button
              onClick={() => setActiveTab('queue')}
              className={`py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'queue' ? 'bg-brass-400 text-vinyl-950' : 'text-cream-300'
              }`}
            >
              <ListMusic className="w-4 h-4" />
              Playlist & Ajout
            </button>
            <button
              onClick={() => setActiveTab('scores')}
              className={`py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition ${
                activeTab === 'scores' ? 'bg-brass-400 text-vinyl-950' : 'text-cream-300'
              }`}
            >
              <Trophy className="w-4 h-4" />
              Scores ({state.players.length})
            </button>
          </div>

          {/* TAB 1: MAIN ROUND CONTROL */}
          {activeTab === 'control' && (
            <div className="space-y-4">
              {/* Secret Track Card (Visible ONLY to GM) */}
              <div className="jukebox-card rounded-3xl p-4 sm:p-5">
                <div className="flex items-start gap-4">
                  {currentTrack.artworkUrl ? (
                    <img
                      src={currentTrack.artworkUrl}
                      alt=""
                      className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border border-brass-400/40 shrink-0 shadow-lg"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-2xl bg-vinyl-950 flex items-center justify-center text-3xl shrink-0">
                      💿
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded bg-jukebox-coral/20 text-jukebox-coral font-bold">
                        Réponse MJ
                      </span>
                      <span className="font-mono text-[11px] text-brass-300">
                        {currentTrack.year || currentTrack.decade}
                      </span>
                      {typeof currentTrack.appearanceRate === 'number' && (
                        <span
                          className={`font-mono text-[10px] px-2 py-0.5 rounded ${
                            (currentTrack.previousPlays ?? 0) > 0
                              ? 'bg-brass-500/15 text-brass-300'
                              : 'bg-jukebox-mint/15 text-jukebox-mint'
                          }`}
                        >
                          {(currentTrack.previousPlays ?? 0) > 0
                            ? `Déjà cité ${currentTrack.previousPlays}× • ${currentTrack.appearanceRate}%`
                            : 'Inédit • 100%'}
                        </span>
                      )}
                    </div>
                    <h2 className="font-display text-xl sm:text-2xl font-black text-cream-50 leading-tight truncate">
                      {currentTrack.artist}
                    </h2>
                    <p className="text-base sm:text-lg font-semibold text-brass-300 truncate">
                      « {currentTrack.title} »
                    </p>
                    <p className="text-xs text-cream-300/70 mt-1 truncate">
                      🎯 {currentTrack.targetReason}
                    </p>
                  </div>
                </div>

                {/* Audio Controls synced to Main Screen */}
                <div className="mt-4 pt-4 border-t border-brass-400/15 flex flex-wrap items-center gap-2.5">
                  <button
                    onClick={() =>
                      socket.emit('gm:playback', {
                        code,
                        action: round.isPlaying ? 'pause' : 'play',
                      })
                    }
                    className={`flex-1 min-w-[140px] py-3 px-4 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition shadow-lg ${
                      round.isPlaying
                        ? 'bg-jukebox-coral text-vinyl-950'
                        : 'bg-jukebox-mint text-vinyl-950'
                    }`}
                  >
                    {round.isPlaying ? (
                      <>
                        <Pause className="w-4 h-4 fill-current" /> Pause TV
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" /> Lancer l’extrait
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => socket.emit('gm:playback', { code, action: 'restart' })}
                    className="py-3 px-3.5 rounded-2xl bg-vinyl-950 border border-brass-400/25 hover:border-brass-400 text-cream-100 text-sm font-semibold flex items-center gap-1.5"
                    title="Rejouer depuis le début"
                  >
                    <RotateCcw className="w-4 h-4 text-brass-300" />
                    Rejouer
                  </button>

                  <button
                    disabled={round.hintDecadeRevealed || round.revealed}
                    onClick={() => socket.emit('gm:revealHint', { code, hint: 'decade' })}
                    className="py-3 px-3.5 rounded-2xl bg-vinyl-950 border border-brass-400/25 text-xs font-semibold text-brass-300 disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    Indice Décennie
                  </button>

                  <button
                    disabled={round.hintGenreRevealed || round.revealed}
                    onClick={() => socket.emit('gm:revealHint', { code, hint: 'genre' })}
                    className="py-3 px-3.5 rounded-2xl bg-vinyl-950 border border-brass-400/25 text-xs font-semibold text-jukebox-mint disabled:opacity-40 flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Indice Style
                  </button>
                </div>

                {/* Volume slider */}
                <div className="mt-3 flex items-center gap-3 text-xs font-mono text-cream-300/75">
                  <Volume2 className="w-4 h-4 text-brass-300 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={state.volume}
                    onChange={(e) =>
                      socket.emit('gm:volume', { code, volume: Number(e.target.value) })
                    }
                    className="w-full accent-brass-400"
                  />
                  <span className="w-9 text-right">{Math.round(state.volume * 100)}%</span>
                </div>
              </div>

              {/* Current Round Status Banner */}
              <div className="grid grid-cols-2 gap-2.5">
                <div
                  className={`rounded-2xl px-3.5 py-2.5 border text-xs font-semibold flex items-center justify-between ${
                    artistWinner
                      ? 'bg-brass-400/20 border-brass-400/50 text-brass-200'
                      : 'bg-vinyl-900/75 border-brass-400/15 text-cream-300/60'
                  }`}
                >
                  <span>🎤 Artiste</span>
                  <span className="truncate font-bold">
                    {artistWinner ? artistWinner.name : 'À trouver'}
                  </span>
                </div>

                <div
                  className={`rounded-2xl px-3.5 py-2.5 border text-xs font-semibold flex items-center justify-between ${
                    titleWinner
                      ? 'bg-jukebox-coral/20 border-jukebox-coral/50 text-jukebox-coral'
                      : 'bg-vinyl-900/75 border-brass-400/15 text-cream-300/60'
                  }`}
                >
                  <span>🎵 Titre</span>
                  <span className="truncate font-bold">
                    {titleWinner ? titleWinner.name : 'À trouver'}
                  </span>
                </div>
              </div>

              {/* Award Points to Players */}
              <div className="jukebox-card rounded-3xl p-4 sm:p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-lg font-bold text-cream-50">
                    Qui a trouvé la bonne réponse ?
                  </h3>
                  {(round.artistWinnerId || round.titleWinnerId || round.revealed) && (
                    <button
                      onClick={() => socket.emit('gm:undoRound', { code })}
                      className="text-xs font-mono text-jukebox-coral hover:underline flex items-center gap-1"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      Annuler manche
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {state.players.map((p) => {
                    const artistDone = Boolean(round.artistWinnerId);
                    const titleDone = Boolean(round.titleWinnerId);
                    const bothDone = artistDone && titleDone;
                    const bothPoints =
                      (!artistDone ? state.settings.pointsArtist : 0) +
                      (!titleDone ? state.settings.pointsTitle : 0) +
                      (!artistDone && !titleDone ? state.settings.bonusBoth : 0);

                    return (
                      <div
                        key={p.id}
                        className="rounded-2xl p-3 bg-vinyl-950/85 border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        style={{ borderColor: `${p.color}40` }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-9 h-9 rounded-full flex items-center justify-center text-lg shrink-0"
                            style={{ backgroundColor: `${p.color}30`, border: `2px solid ${p.color}` }}
                          >
                            {p.avatar}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-cream-50 truncate">{p.name}</p>
                            <p className="font-mono text-xs text-brass-300">{p.score} pts</p>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 sm:w-auto">
                          <button
                            disabled={artistDone}
                            onClick={() =>
                              socket.emit('gm:award', { code, playerId: p.id, kind: 'artist' })
                            }
                            className="py-2.5 px-3 rounded-xl bg-brass-500/20 border border-brass-400/45 hover:bg-brass-400 hover:text-vinyl-950 text-brass-300 font-bold text-xs transition disabled:opacity-30 flex items-center justify-center gap-1"
                          >
                            <Mic2 className="w-3.5 h-3.5" />
                            Artiste +{state.settings.pointsArtist}
                          </button>

                          <button
                            disabled={titleDone}
                            onClick={() =>
                              socket.emit('gm:award', { code, playerId: p.id, kind: 'title' })
                            }
                            className="py-2.5 px-3 rounded-xl bg-jukebox-coral/20 border border-jukebox-coral/45 hover:bg-jukebox-coral hover:text-vinyl-950 text-jukebox-coral font-bold text-xs transition disabled:opacity-30 flex items-center justify-center gap-1"
                          >
                            <Music2 className="w-3.5 h-3.5" />
                            Titre +{state.settings.pointsTitle}
                          </button>

                          <button
                            disabled={bothDone}
                            onClick={() =>
                              socket.emit('gm:award', { code, playerId: p.id, kind: 'both' })
                            }
                            className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-brass-400 to-jukebox-coral text-vinyl-950 font-extrabold text-xs transition hover:brightness-110 disabled:opacity-30 flex items-center justify-center gap-1 shadow"
                          >
                            <Star className="w-3.5 h-3.5 fill-current" />
                            Tout +{bothPoints}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Round Actions: Reveal / Next Round */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  disabled={round.revealed}
                  onClick={() => socket.emit('gm:revealRound', { code })}
                  className="py-3.5 px-4 rounded-2xl bg-vinyl-900 border border-brass-400/35 hover:border-brass-400 text-cream-100 font-bold text-sm disabled:opacity-40 flex items-center justify-center gap-2 transition"
                >
                  <Eye className="w-4 h-4 text-brass-300" />
                  {round.revealed ? 'Réponse déjà révélée' : 'Révéler (Personne n’a trouvé)'}
                </button>

                <button
                  disabled={Boolean(state.isBufferingNext && round.index + 1 >= state.playlist.length)}
                  onClick={() => socket.emit('gm:nextRound', { code })}
                  className={`py-3.5 px-4 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 transition shadow-lg disabled:opacity-60 ${
                    round.revealed
                      ? 'bg-gradient-to-r from-jukebox-mint to-brass-400 text-vinyl-950 animate-pulse-glow'
                      : 'bg-brass-400 text-vinyl-950 hover:brightness-110'
                  }`}
                >
                  {!state.settings.infiniteMode &&
                  round.index + 1 >= Math.max(state.settings.totalRounds, state.playlist.length) ? (
                    <>
                      <Trophy className="w-4 h-4" /> Afficher le Podium Final
                    </>
                  ) : state.isBufferingNext && round.index + 1 >= state.playlist.length ? (
                    <>Découverte du morceau suivant...</>
                  ) : (
                    <>
                      {state.settings.infiniteMode
                        ? `Manche Suivante (#${round.index + 2})`
                        : `Manche Suivante (${round.index + 2}/${Math.max(state.settings.totalRounds, state.playlist.length)})`}
                      <SkipForward className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: PLAYLIST QUEUE & MANUAL SEARCH */}
          {activeTab === 'queue' && (
            <div className="space-y-4">
              {/* Live Search to insert custom track */}
              <div className="jukebox-card rounded-3xl p-4 sm:p-5">
                <h3 className="font-display text-lg font-bold text-cream-50 mb-3 flex items-center gap-2">
                  <Search className="w-4 h-4 text-brass-300" />
                  Ajouter un morceau à la volée (iTunes / Deezer)
                </h3>
                <form onSubmit={handleSearch} className="flex gap-2">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Artiste ou titre (ex: Céline Dion, Queen...)"
                    className="flex-1 rounded-xl bg-vinyl-950 border border-brass-400/25 px-3.5 py-2.5 text-sm text-cream-50 focus:outline-none focus:border-brass-400"
                  />
                  <button
                    type="submit"
                    disabled={searching}
                    className="px-4 py-2.5 rounded-xl bg-brass-400 text-vinyl-950 font-bold text-sm"
                  >
                    {searching ? '...' : 'Chercher'}
                  </button>
                </form>

                {searchResults.length > 0 && (
                  <div className="mt-3 space-y-2 max-h-72 overflow-y-auto pr-1">
                    {searchResults.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-vinyl-950/80 border border-brass-400/15"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {t.artworkUrl && (
                            <img src={t.artworkUrl} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-cream-50 truncate">{t.artist}</p>
                            <p className="text-xs text-cream-300/75 truncate">
                              {t.title} {t.year ? `(${t.year})` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleLocalPreview(t)}
                            className="p-2 rounded-lg bg-vinyl-800 text-brass-300 hover:bg-vinyl-700"
                            title="Pré-écouter sur cet appareil"
                          >
                            {previewPlayingId === t.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              socket.emit('gm:addTrack', { code, track: t, insertNext: true });
                              setSearchResults((prev) => prev.filter((x) => x.id !== t.id));
                            }}
                            className="px-2.5 py-2 rounded-lg bg-jukebox-mint text-vinyl-950 font-bold text-xs flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Suivant
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Current Playlist Queue */}
              <div className="jukebox-card rounded-3xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-cream-50">
                      File d’attente dynamique ({state.playlist.length} prêts)
                    </h3>
                    <p className="text-[11px] text-cream-300/70">
                      Génération automatique continue sur Deezer & iTunes (3 manches d’avance)
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(state.isBufferingNext)}
                    onClick={() => socket.emit('gm:generateExtraTrack', { code })}
                    className="px-3 py-2 rounded-xl bg-brass-500/20 border border-brass-400/40 text-xs font-bold text-brass-300 hover:bg-brass-500/30 transition flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {state.isBufferingNext ? 'Découverte...' : '+ Générer un titre'}
                  </button>
                </div>
                <div className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
                  {state.playlist.map((t, idx) => {
                    const isCurrent = idx === round.index;
                    const isPast = idx < round.index;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center justify-between gap-2.5 p-2.5 rounded-xl border ${
                          isCurrent
                            ? 'bg-brass-500/20 border-brass-400'
                            : isPast
                              ? 'bg-vinyl-950/40 border-brass-400/10 opacity-55'
                              : 'bg-vinyl-950/75 border-brass-400/15'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono text-xs w-6 text-center text-brass-300 font-bold">
                            {isCurrent ? '▶' : idx + 1}
                          </span>
                          {t.artworkUrl && (
                            <img src={t.artworkUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-cream-50 truncate">
                              {t.artist} — <span className="font-normal text-cream-200">{t.title}</span>
                            </p>
                            <p className="text-[11px] text-cream-300/70 truncate">
                              {t.targetReason} {t.year ? `• ${t.year}` : ''}
                            </p>
                          </div>
                        </div>

                        {!isCurrent && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => socket.emit('gm:jumpToRound', { code, index: idx })}
                              className="px-2 py-1 rounded-lg bg-vinyl-800 text-[11px] font-mono text-brass-300 hover:bg-vinyl-700"
                            >
                              Jouer
                            </button>
                            <button
                              onClick={() => socket.emit('gm:removeTrack', { code, trackId: t.id })}
                              className="p-1.5 rounded-lg text-cream-300/60 hover:text-jukebox-coral"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: SCORES & MANUAL ADJUSTMENT */}
          {activeTab === 'scores' && (
            <div className="jukebox-card rounded-3xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-cream-50">
                  Classement & Ajustement Manuel
                </h3>
                <button
                  onClick={() => socket.emit('gm:backToLobby', { code })}
                  className="text-xs font-mono text-cream-300 hover:text-brass-300 flex items-center gap-1"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Retour Lobby
                </button>
              </div>
              {sortedPlayers.map((p, i) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-vinyl-950/80 border border-brass-400/15"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-xs text-brass-300 w-5">#{i + 1}</span>
                    <span className="text-xl">{p.avatar}</span>
                    <span className="font-bold text-cream-50 truncate">{p.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => socket.emit('gm:adjustScore', { code, playerId: p.id, delta: -1 })}
                      className="w-8 h-8 rounded-lg bg-vinyl-800 border border-brass-400/20 text-cream-100 font-bold"
                    >
                      -1
                    </button>
                    <span className="font-mono text-lg font-extrabold text-brass-300 w-9 text-center">
                      {p.score}
                    </span>
                    <button
                      onClick={() => socket.emit('gm:adjustScore', { code, playerId: p.id, delta: 1 })}
                      className="w-8 h-8 rounded-lg bg-brass-400 text-vinyl-950 font-bold"
                    >
                      +1
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================== PHASE: FINISHED ===================== */}
      {state.phase === 'finished' && (
        <div className="jukebox-card rounded-3xl p-6 text-center space-y-5">
          <Trophy className="w-12 h-12 text-brass-400 mx-auto" />
          <h2 className="font-display text-3xl font-bold brass-text">
            Partie terminée !
          </h2>
          <p className="text-sm text-cream-200">
            Le podium final est affiché sur l’Écran Principal.
          </p>

          <div className="space-y-2 max-w-md mx-auto text-left">
            {sortedPlayers.map((p, i) => (
              <div
                key={p.id}
                className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-vinyl-950/80 border border-brass-400/15"
              >
                <span className="font-semibold text-cream-100">
                  #{i + 1} {p.avatar} {p.name}
                </span>
                <span className="font-mono font-bold text-brass-300">{p.score} pts</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              onClick={() => socket.emit('gm:backToLobby', { code })}
              className="px-5 py-3 rounded-2xl bg-brass-400 text-vinyl-950 font-bold flex items-center gap-2"
            >
              <Check className="w-4 h-4" />
              Nouvelle manche (garder les joueurs)
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
