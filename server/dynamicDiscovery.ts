import crypto from 'crypto';
import type { DecadeId, MusicGenreId, Track } from '../shared/types.js';
import { DECADES, GENRES } from '../shared/types.js';
import {
  appearanceStore,
  makeTrackKey,
  normalizeFranchiseKey,
  weightedShuffle,
} from './appearanceStore.js';
import { yearToDecade } from './musicApi.js';
import { discoverDedicatedMainTheme } from './mediaThemesApi.js';

interface DeezerPlaylistItem {
  id: number;
  title: string;
  nb_tracks?: number;
}

interface DeezerTrackItem {
  id: number;
  title: string;
  title_short?: string;
  rank?: number;
  preview?: string;
  artist?: { id?: number; name: string };
  album?: { title?: string; cover_xl?: string; cover_big?: string; cover_medium?: string };
}

interface ItunesSongItem {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName?: string;
  releaseDate?: string;
  previewUrl?: string;
  artworkUrl100?: string;
}

export interface DiscoveredCandidate {
  title: string;
  artist: string;
  album?: string;
  year?: number;
  previewUrl: string;
  artworkUrl: string;
  source: 'deezer' | 'itunes';
  rank: number; // Popularity hint (0..1_000_000)
}

interface BucketPool {
  candidates: DiscoveredCandidate[];
  seenKeys: Set<string>;
  fetchedPlaylistIds: Set<number>;
  queryIndex: number;
  lastFetchedAt: number;
}

const POOL_TTL_MS = 12 * 60 * 1000; // Refresh Deezer signed preview URLs every 12 minutes
const bucketPools = new Map<string, BucketPool>();

const VOCAL_JUNK_REGEX =
  /\b(karaoke|karaoké|tribute|instrumental|cover|lullaby|berceuse|ringtone|8-bit|8 bit|piano version|music box|backing track|made famous|originally performed|sped up|slowed|reverb|lo-fi|lofi|8d audio|nightcore|medley|megamix|workout mix)\b/i;

const INSTRUMENTAL_GENRE_JUNK_REGEX =
  /\b(karaoke|karaoké|lullaby|berceuse|ringtone|music box|sped up|slowed|8d audio|nightcore|workout mix|sleep music|study beats|remix)\b/i;

const PLAYLIST_JUNK_REGEX =
  /\b(karaoke|karaoké|instrumental|lullaby|berceuse|sleep|dormir|study|lo-fi|lofi|sped up|slowed|nightcore|workout|fitness|cover|tribute|remix)\b/i;

const INSTRUMENTAL_OK_GENRES = new Set<MusicGenreId>(['classique', 'films_series', 'jeux_video']);
const MAIN_THEME_ONLY_GENRES = new Set<MusicGenreId>(['films_series', 'jeux_video']);

const MAIN_THEME_KEYWORD_REGEX =
  /\b(main\s*theme|main\s*title|theme\s*(from|of|song)|opening(\s*theme|\s*title)?|g[eé]n[eé]rique|title\s*(theme|screen)|overture|ouverture|intro\s*theme|(?<!\b(love|battle|boss|ending|sad|chase|credit|credits|victory|menu|shop|sleep|calm|night|dark|character|lily's|leia's|luke's|yoda's)\s)\btheme\b)\b/i;

const SUB_THEME_EXCLUDE_REGEX =
  /\b(love\s*theme|battle\s*theme|boss\s*theme|ending\s*theme|end\s*theme|sad\s*theme|chase\s*theme|victory\s*theme|death\s*theme|shop\s*theme|sleep\s*theme|lily's\s*theme)\b/i;

const ALBUM_JUNK_REGEX =
  /\b(lofi|lo-fi|karaoke|karaok[eé]|8-bit|8 bit|music\s*box|lullaby|berceuse|sleep|study|relax|workout|piano\s*covers?|guitar\s*covers?|tribute\s*to)\b/i;

const OST_FILLER_REGEX =
  /\b(reprise|variation|interlude|cutscene|epilogue|ambient|dialogue|bonus\s*track|demo|part\s*[2-9]|pt\.?\s*[2-9]|act\s*[2-9]|scene\s*\d+|level\s*[2-9]|stage\s*[2-9]|dungeon|cave|shop|game\s*over|unused|alt(ernate)?\s*version|medley|inspired\s*by)\b/i;

const MAIN_THEME_PLAYLIST_EXCLUDE_REGEX =
  /\b(fifa|gta\s*radio|nba\s*2k|madden|nhl|need\s*for\s*speed|tony\s*hawk|cyberpunk\s*radio|forza|rocket\s*league|fortnite|tiktok|workout|gym|study|sleep|lofi|lo-fi|chill)\b/i;

const MAIN_THEME_PLAYLIST_BONUS_REGEX =
  /\b(theme|th[eè]me|main|g[eé]n[eé]rique|opening|ost|score|orchestra|symphony|culte|iconic|famous|best|classic)\b/i;

async function fetchJson<T>(url: string, timeoutMs = 6500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'BlindtestIRLCentenaire/2.0' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cleanTitle(raw: string): string {
  let cleaned = raw
    .replace(/\s*[-–]\s*(\d{4}\s*)?(remaster(ed)?|radio edit|single version|album version|original mix).*$/i, '')
    .replace(/\s*\((remaster(ed)?[^)]*|radio edit|album version|original[^)]*|from\s+["'][^"']+["'])\)/gi, '')
    .trim();
  // Deduplicate "X : X" titles occasionally returned by orchestral compilations
  const dupParts = cleaned.split(/\s+:\s+/);
  if (dupParts.length === 2 && dupParts[0].toLowerCase() === dupParts[1].toLowerCase()) {
    cleaned = dupParts[0].trim();
  }
  return cleaned.length > 0 && cleaned.length < 85 ? cleaned : raw.trim();
}

function upgradeItunesArt(url?: string): string {
  if (!url) return '';
  return url.replace('100x100bb', '600x600bb').replace('100x100', '600x600');
}

function decadeShort(decade: DecadeId): string {
  return decade.slice(2, 4); // "1980s" -> "80", "2000s" -> "00"
}

function decadeFrench(decade: DecadeId): string {
  switch (decade) {
    case '1940s': return 'années 40';
    case '1950s': return 'années 50';
    case '1960s': return 'années 60';
    case '1970s': return 'années 70';
    case '1980s': return 'années 80';
    case '1990s': return 'années 90';
    case '2000s': return 'années 2000';
    case '2010s': return 'années 2010';
    case '2020s': return 'années 2020';
  }
}

function decadeEnglish(decade: DecadeId): string {
  return decade; // e.g., "1980s", "2000s"
}

/**
 * Build rich, targeted live discovery queries for any (genre, decade) combination.
 */
function buildDiscoveryQueries(genre: MusicGenreId, decade: DecadeId): string[] {
  const fr = decadeFrench(decade);
  const en = decadeEnglish(decade);
  const short = decadeShort(decade);

  switch (genre) {
    case 'variete_fr':
      return [
        `variété française ${fr}`,
        `tubes français ${fr}`,
        `chanson française ${fr}`,
        `blind test français ${short}`,
        `hits français ${en}`,
      ];
    case 'retro_chanson':
      return [
        `chanson française ${fr}`,
        `yéyé ${fr}`,
        `classiques chanson française rétro`,
        `oldies français 50 60`,
        `guinguette chanson française`,
      ];
    case 'pop_intl':
      return [
        `pop hits ${en}`,
        `tubes internationaux ${fr}`,
        `best pop ${en}`,
        `greatest hits ${en}`,
        `blind test ${fr} pop`,
      ];
    case 'rock':
      return [
        `classic rock ${en}`,
        `best rock ${en}`,
        `rock hits ${en}`,
        `tubes rock ${fr}`,
        `rock anthems ${en}`,
      ];
    case 'metal':
      return [
        `metal hits ${en}`,
        `classic metal ${en}`,
        `hard rock metal ${en}`,
        `best heavy metal`,
        `metal anthems`,
      ];
    case 'rap_hiphop':
      return [
        `rap français ${fr}`,
        `hip hop classics ${en}`,
        `rap hits ${en}`,
        `classic rap ${en}`,
        `best hip hop ${en}`,
      ];
    case 'rnb_soul':
      return [
        `r&b hits ${en}`,
        `soul classics ${en}`,
        `rnb ${fr}`,
        `best r&b ${en}`,
        `classic soul r&b`,
      ];
    case 'disco_funk':
      return [
        `disco funk ${en}`,
        `tubes disco ${fr}`,
        `funk classics ${en}`,
        `best disco hits`,
        `groove funk dancefloor`,
      ];
    case 'electro':
      return [
        `electro dance ${en}`,
        `house club hits ${en}`,
        `french touch electro`,
        `best edm ${en}`,
        `tubes club ${fr}`,
      ];
    case 'jazz_blues':
      return [
        `jazz classics ${en}`,
        `best jazz standards`,
        `blues classics`,
        `swing jazz vocal`,
        `smooth jazz essentials`,
      ];
    case 'classique':
      return [
        `best classical music`,
        `classical music essentials`,
        `mozart beethoven vivaldi`,
        `musique classique incontournables`,
        `famous opera classical`,
      ];
    case 'films_series':
      return [
        `movie main theme`,
        `tv series theme songs`,
        `génériques séries tv`,
        `film theme orchestra`,
        `main title soundtrack`,
      ];
    case 'dessins_animes':
      return [
        `disney hits français`,
        `disney classics soundtrack`,
        `best anime openings`,
        `génériques dessins animés`,
        `pixar disney songs`,
      ];
    case 'jeux_video':
      return [
        `video game main theme`,
        `video game themes orchestra`,
        `zelda mario halo theme`,
        `famous video game themes`,
        `video game main title`,
      ];
    case 'reggae':
      return [
        `reggae classics ${en}`,
        `best reggae hits`,
        `reggae français`,
        `roots reggae dub`,
        `jamaican reggae classics`,
      ];
    case 'latino_soleil':
      return [
        `tubes latino ${fr}`,
        `latin hits ${en}`,
        `salsa reggaeton hits`,
        `musiques soleil été ${fr}`,
        `best latin party`,
      ];
    case 'country_folk':
      return [
        `country classics ${en}`,
        `best country hits ${en}`,
        `folk classics ${en}`,
        `country anthems`,
        `indie folk hits`,
      ];
    case 'comedies_musicales':
      return [
        `comédies musicales françaises`,
        `best musicals broadway`,
        `tubes comédies musicales`,
        `musical theatre hits`,
        `comédie musicale cultes`,
      ];
  }
}

function isJunkTrack(genre: MusicGenreId, artist: string, title: string, album?: string): boolean {
  const rx = INSTRUMENTAL_OK_GENRES.has(genre) ? INSTRUMENTAL_GENRE_JUNK_REGEX : VOCAL_JUNK_REGEX;
  if (rx.test(title) || rx.test(artist)) return true;
  if (album && ALBUM_JUNK_REGEX.test(album)) return true;
  if (MAIN_THEME_ONLY_GENRES.has(genre) && (OST_FILLER_REGEX.test(title) || SUB_THEME_EXCLUDE_REGEX.test(title))) {
    return true;
  }
  if (!INSTRUMENTAL_OK_GENRES.has(genre) && /\b(live at|live in|concert|acoustic version)\b/i.test(title)) {
    return true;
  }
  return false;
}

function isMainThemeCandidate(genre: MusicGenreId, c: DiscoveredCandidate): boolean {
  if (!MAIN_THEME_ONLY_GENRES.has(genre)) return true;
  if (SUB_THEME_EXCLUDE_REGEX.test(c.title)) return false;
  // Strictly require an explicit main theme / main title / opening / générique / overture marker in title!
  return MAIN_THEME_KEYWORD_REGEX.test(c.title);
}

function addCandidate(pool: BucketPool, genre: MusicGenreId, c: DiscoveredCandidate) {
  if (!c.previewUrl || !c.artist || !c.title) return;
  if (isJunkTrack(genre, c.artist, c.title, c.album)) return;
  const cleaned = cleanTitle(c.title);
  const key = makeTrackKey(c.artist, cleaned);
  if (!key || pool.seenKeys.has(key)) return;
  pool.seenKeys.add(key);
  pool.candidates.push({ ...c, title: cleaned });
}

/**
 * Fetch fresh tracks dynamically from Deezer playlists + Deezer search + iTunes for a (genre, decade) bucket.
 */
async function populateBucketPool(
  genre: MusicGenreId,
  decade: DecadeId,
  pool: BucketPool
): Promise<void> {
  const queries = buildDiscoveryQueries(genre, decade);
  const q1 = queries[pool.queryIndex % queries.length];
  const q2 = queries[(pool.queryIndex + 1) % queries.length];
  pool.queryIndex += 1;

  // 1. Search Deezer playlists matching this genre + decade (richest source of curated hits)
  const playlistResults = await Promise.all([
    fetchJson<{ data?: DeezerPlaylistItem[] }>(
      `https://api.deezer.com/search/playlist?q=${encodeURIComponent(q1)}&limit=10`
    ),
    fetchJson<{ data?: DeezerPlaylistItem[] }>(
      `https://api.deezer.com/search/playlist?q=${encodeURIComponent(q2)}&limit=8`
    ),
  ]);

  const rawPlaylists = [
    ...(playlistResults[0]?.data || []),
    ...(playlistResults[1]?.data || []),
  ].filter(
    (pl) =>
      pl.id &&
      (pl.nb_tracks ?? 0) >= 12 &&
      !pool.fetchedPlaylistIds.has(pl.id) &&
      (INSTRUMENTAL_OK_GENRES.has(genre) || !PLAYLIST_JUNK_REGEX.test(pl.title || '')) &&
      (!MAIN_THEME_ONLY_GENRES.has(genre) || !MAIN_THEME_PLAYLIST_EXCLUDE_REGEX.test(pl.title || ''))
  );

  // Deduplicate playlists; for main-theme genres prefer playlists explicitly focused on themes/openings/classics
  const sortedPlaylists = MAIN_THEME_ONLY_GENRES.has(genre)
    ? [...rawPlaylists].sort((a, b) => {
        const aScore = MAIN_THEME_PLAYLIST_BONUS_REGEX.test(a.title || '') ? 1 : 0;
        const bScore = MAIN_THEME_PLAYLIST_BONUS_REGEX.test(b.title || '') ? 1 : 0;
        return bScore - aScore;
      })
    : rawPlaylists;

  const uniquePlaylists: DeezerPlaylistItem[] = [];
  const seenPl = new Set<number>();
  for (const pl of sortedPlaylists) {
    if (!seenPl.has(pl.id)) {
      seenPl.add(pl.id);
      uniquePlaylists.push(pl);
    }
    if (uniquePlaylists.length >= 4) break;
  }

  const trackFetches = uniquePlaylists.map((pl) => {
    pool.fetchedPlaylistIds.add(pl.id);
    return fetchJson<{ data?: DeezerTrackItem[] }>(
      `https://api.deezer.com/playlist/${pl.id}/tracks?limit=100`
    );
  });

  const plTrackLists = await Promise.all(trackFetches);

  for (const list of plTrackLists) {
    for (const t of list?.data || []) {
      if (!t.preview || !t.artist?.name) continue;
      const cand: DiscoveredCandidate = {
        title: t.title_short || t.title,
        artist: t.artist.name,
        album: t.album?.title,
        previewUrl: t.preview,
        artworkUrl: t.album?.cover_xl || t.album?.cover_big || t.album?.cover_medium || '',
        source: 'deezer',
        rank: t.rank ?? 250_000,
      };
      if (MAIN_THEME_ONLY_GENRES.has(genre) && !isMainThemeCandidate(genre, cand)) continue;
      addCandidate(pool, genre, cand);
    }
  }

  // Also run targeted direct Deezer track search for main-theme genres (or fallback if < 20 tracks)
  if (MAIN_THEME_ONLY_GENRES.has(genre) || pool.candidates.length < 20) {
    const direct = await fetchJson<{ data?: DeezerTrackItem[] }>(
      `https://api.deezer.com/search?q=${encodeURIComponent(q1)}&order=RANKING&limit=50`
    );
    for (const t of direct?.data || []) {
      if (!t.preview || !t.artist?.name) continue;
      const cand: DiscoveredCandidate = {
        title: t.title_short || t.title,
        artist: t.artist.name,
        album: t.album?.title,
        previewUrl: t.preview,
        artworkUrl: t.album?.cover_xl || t.album?.cover_big || t.album?.cover_medium || '',
        source: 'deezer',
        rank: t.rank ?? 250_000,
      };
      if (MAIN_THEME_ONLY_GENRES.has(genre) && !isMainThemeCandidate(genre, cand)) continue;
      addCandidate(pool, genre, cand);
    }
  }

  // Fallback 2: iTunes Search API if Deezer returned very few tracks (or had rate-limit/outage)
  if (pool.candidates.length < 15) {
    const itunesRes = await fetchJson<{ results?: ItunesSongItem[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(q1)}&media=music&entity=song&country=FR&limit=40`
    );
    for (const r of itunesRes?.results || []) {
      if (!r.previewUrl || !r.artistName || !r.trackName) continue;
      const year = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined;
      addCandidate(pool, genre, {
        title: r.trackName,
        artist: r.artistName,
        album: r.collectionName,
        year: year && !Number.isNaN(year) ? year : undefined,
        previewUrl: r.previewUrl,
        artworkUrl: upgradeItunesArt(r.artworkUrl100),
        source: 'itunes',
        rank: 200_000,
      });
    }
  }

  pool.lastFetchedAt = Date.now();
}

function formatBucketReason(genre: MusicGenreId, decade: DecadeId): string {
  const meta = GENRES.find((g) => g.id === genre);
  const gLabel = meta?.shortLabel || genre;
  if (meta?.timeless) return `${gLabel} • Intemporel`;
  const dLabel = DECADES.find((d) => d.id === decade)?.label || decade;
  return `${gLabel} • ${dLabel}`;
}

/**
 * Dynamically discover & pick ONE fresh track for a (genre, decade) bucket,
 * honoring per-game de-duplication, artist variety, popularity, and persistent appearance-rate decay!
 */
export async function discoverTrackForBucket(
  genre: MusicGenreId,
  decade: DecadeId,
  options: {
    usedTrackKeys: Set<string>;
    usedFranchiseKeys: Set<string>;
    usedArtistsCount: Map<string, number>;
    lastArtist?: string;
    targetPlayerNames?: string[];
  }
): Promise<Track | null> {
  // Use dedicated entertainment APIs (TVMaze + SteamSpy + Wikipedia + iTunes Soundtrack verification)
  // for Films/Séries and Jeux Vidéo so ONLY genuine Main Themes appear (zero rock/pop leaks, zero duplicate seasons)!
  if (genre === 'jeux_video' || genre === 'films_series') {
    const dedicated = await discoverDedicatedMainTheme(genre, decade, {
      usedTrackKeys: options.usedTrackKeys,
      usedFranchiseKeys: options.usedFranchiseKeys,
      targetPlayerNames: options.targetPlayerNames,
    });
    if (dedicated) return dedicated;
  }

  const meta = GENRES.find((g) => g.id === genre);
  const poolKey = meta?.timeless ? `${genre}::timeless` : `${genre}::${decade}`;
  let pool = bucketPools.get(poolKey);

  // Reset expired pool so Deezer signed preview URLs stay fresh
  if (pool && Date.now() - pool.lastFetchedAt > POOL_TTL_MS) {
    pool = undefined;
    bucketPools.delete(poolKey);
  }

  if (!pool) {
    pool = {
      candidates: [],
      seenKeys: new Set(),
      fetchedPlaylistIds: new Set(),
      queryIndex: Math.floor(Math.random() * 5),
      lastFetchedAt: 0,
    };
    bucketPools.set(poolKey, pool);
  }

  const getUnused = () =>
    pool!.candidates.filter((c) => {
      if (options.usedTrackKeys.has(makeTrackKey(c.artist, c.title))) return false;
      if (MAIN_THEME_ONLY_GENRES.has(genre) && options.usedFranchiseKeys.has(normalizeFranchiseKey(c.album || c.title))) {
        return false;
      }
      return true;
    });

  const countUnplayedUnused = () =>
    getUnused().filter((c) => appearanceStore.getTrackPlayCount(c.artist, c.title) === 0).length;

  // Populate or fetch MORE playlists whenever unplayed tracks in this bucket drop below 10!
  if (countUnplayedUnused() < 10) {
    await populateBucketPool(genre, decade, pool);
  }

  // Try one extra query batch if still empty
  if (getUnused().length === 0) {
    await populateBucketPool(genre, decade, pool);
  }

  const unusedRaw = getUnused();
  if (unusedRaw.length === 0) return null;

  // For films/series & video games fallback, keep strict main-theme filter
  const filteredByGenre = MAIN_THEME_ONLY_GENRES.has(genre)
    ? unusedRaw.filter((c) => isMainThemeCandidate(genre, c))
    : unusedRaw;
  const unused = filteredByGenre.length > 0 ? filteredByGenre : unusedRaw;

  // STRICT TIER 1 (never-played tracks) BEFORE TIER 2 (already-played tracks)!
  // This guarantees a previously played famous track can NEVER keep winning over unplayed songs.
  const unplayedTier = unused.filter(
    (c) => appearanceStore.getTrackPlayCount(c.artist, c.title) === 0
  );
  const tierPool = unplayedTier.length > 0 ? unplayedTier : unused;

  // Prefer artists not played back-to-back and not over-represented in this game
  const preferred = tierPool.filter((c) => {
    const aLower = c.artist.toLowerCase();
    if (options.lastArtist && aLower === options.lastArtist.toLowerCase()) return false;
    return (options.usedArtistsCount.get(aLower) ?? 0) < 2;
  });

  const selectionPool = preferred.length > 0 ? preferred : tierPool;

  // Weight each candidate: appearanceStore strictly dominates; popularity is a gentle tie-breaker (0.7..1.0)
  const ordered = weightedShuffle(selectionPool, (c) => {
    const historyWeight = appearanceStore.getWeight(c.artist, c.title);
    const normRank = Math.min(1, (c.rank || 250_000) / 800_000);
    const popTieBreaker = 0.7 + 0.3 * normRank;
    // Extra cooldown penalty if played very recently (< 30 min) and we fell through to Tier 2
    const lastPlayed = appearanceStore.getLastPlayedAt(c.artist, c.title);
    const recentCooldown = lastPlayed > 0 && Date.now() - lastPlayed < 30 * 60 * 1000 ? 0.15 : 1.0;
    return historyWeight * popTieBreaker * recentCooldown;
  });

  const chosen = ordered[0];
  if (!chosen) return null;

  return {
    id: crypto.randomUUID(),
    title: chosen.title,
    artist: chosen.artist,
    album: chosen.album,
    year: chosen.year,
    decade: chosen.year ? yearToDecade(chosen.year) : decade,
    genre,
    previewUrl: chosen.previewUrl,
    artworkUrl: chosen.artworkUrl,
    source: chosen.source,
    franchiseKey: MAIN_THEME_ONLY_GENRES.has(genre)
      ? normalizeFranchiseKey(chosen.album || chosen.title)
      : undefined,
    targetReason: formatBucketReason(genre, decade),
    targetPlayerNames: options.targetPlayerNames,
    previousPlays: appearanceStore.getTrackPlayCount(chosen.artist, chosen.title),
    appearanceRate: appearanceStore.getAppearanceRatePercent(chosen.artist, chosen.title),
  };
}
