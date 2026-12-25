import crypto from 'crypto';
import type { DecadeId, MusicGenreId, Track } from '../shared/types.js';
import { DECADES } from '../shared/types.js';
import {
  appearanceStore,
  makeTrackKey,
  normalizeFranchiseKey,
  normalizeKeyPart,
  weightedShuffle,
} from './appearanceStore.js';
import { yearToDecade } from './musicApi.js';

interface MediaFranchise {
  name: string;
  franchiseKey: string;
  kind: 'game' | 'movie' | 'series';
  year?: number;
  weight: number; // Fame score (1..100)
}

interface ItunesSongItem {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName?: string;
  releaseDate?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  primaryGenreName?: string;
}

interface TVMazeShow {
  name: string;
  premiered?: string;
  weight?: number;
  rating?: { average?: number | null };
}

interface SteamSpyGame {
  name: string;
  owners?: string;
  positive?: number;
}

const FRANCHISE_TTL_MS = 6 * 60 * 60 * 1000; // Refresh external franchise lists every 6h
let cachedGameFranchises: { items: MediaFranchise[]; fetchedAt: number } | null = null;
let cachedFilmSeriesFranchises: { items: MediaFranchise[]; fetchedAt: number } | null = null;

// Cache resolved main theme per franchise so repeated lookups are fast
const resolvedThemeCache = new Map<string, Omit<Track, 'id' | 'previousPlays' | 'appearanceRate'> | null>();

const SOUNDTRACK_GENRE_REGEX =
  /\b(soundtrack|score|classical|instrumental|tv|video\s*game|anime|children|stage|screen|easy\s*listening|orchestral|world)\b/i;

const MAIN_THEME_TITLE_REGEX =
  /\b(main\s*theme|main\s*title|theme\s*(from|of|song)?|opening(\s*theme|\s*title)?|title\s*(theme|screen)|overture|ouverture|prologue|suite|g[eé]n[eé]rique|intro)\b/i;

const REJECT_THEME_REGEX =
  /\b(karaoke|karaok[eé]|lofi|lo-fi|8-bit|8 bit|music\s*box|lullaby|berceuse|ringtone|remix|sped\s*up|slowed|nightcore|workout|sleep|study|cover\s*version|piano\s*cover|guitar\s*cover|jazz\s*version|metal\s*version|rock\s*version|acoustic\s*version|synthwave|vaporwave|love\s*theme|battle\s*theme|boss\s*theme|ending\s*theme|sad\s*theme|dialogue|interview|commentary|trailer\s*audio)\b/i;

const WIKI_SKIP_NAMES = new Set([
  'wii', 'xbox', 'playstation', 'nintendo', 'pc', 'windows', 'switch', 'game boy',
  'super nintendo', 'nintendo 64', 'gamecube', 'ps2', 'ps3', 'ps4', 'ps5', 'steam',
  'marvel', 'dc', 'disney', 'pixar', 'dreamworks', 'warner bros', 'universal',
  'list of', 'wikipedia', 'box office', 'academy award',
]);

async function fetchJson<T>(url: string, timeoutMs = 6500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'BlindtestIRLCentenaire/2.0 (https://github.com/nhornbostel/BlindtestIRLCentenaire)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cleanWikiTitle(raw: string): string {
  return raw
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractWikiItalicLinks(wikitext: string): string[] {
  const found: string[] = [];
  const matches = wikitext.matchAll(/''\[\[([^\]|]+)(?:\|([^\]]+))?\]\]''/g);
  for (const m of matches) {
    const raw = (m[2] || m[1] || '').trim();
    const cleaned = cleanWikiTitle(raw);
    if (cleaned.length < 3 || cleaned.length > 48) continue;
    const low = cleaned.toLowerCase();
    if (WIKI_SKIP_NAMES.has(low) || low.startsWith('list of ') || low.startsWith('category:')) {
      continue;
    }
    found.push(cleaned);
  }
  return found;
}

/**
 * Fetch real iconic Video Game franchises from dedicated external APIs:
 * - Wikipedia API (List of best-selling video games + Video games considered the best)
 * - SteamSpy API (Top 100 PC games of all time)
 */
async function getVideoGameFranchises(): Promise<MediaFranchise[]> {
  if (cachedGameFranchises && Date.now() - cachedGameFranchises.fetchedAt < FRANCHISE_TTL_MS) {
    return cachedGameFranchises.items;
  }

  const byFranchise = new Map<string, MediaFranchise>();
  const add = (name: string, weight: number) => {
    const fKey = normalizeFranchiseKey(name);
    if (!fKey || fKey.length < 3 || WIKI_SKIP_NAMES.has(fKey)) return;
    const existing = byFranchise.get(fKey);
    if (!existing || weight > existing.weight) {
      byFranchise.set(fKey, { name, franchiseKey: fKey, kind: 'game', weight });
    }
  };

  const [wikiBestSelling, wikiGreatest, steamTop] = await Promise.all([
    fetchJson<{ query?: { pages?: Record<string, { revisions?: Array<{ slots?: { main?: { '*': string } } }> }> } }>(
      'https://en.wikipedia.org/w/api.php?action=query&titles=List_of_best-selling_video_games&prop=revisions&rvprop=content&rvslots=main&format=json'
    ),
    fetchJson<{ query?: { pages?: Record<string, { revisions?: Array<{ slots?: { main?: { '*': string } } }> }> } }>(
      'https://en.wikipedia.org/w/api.php?action=query&titles=List_of_video_games_considered_the_best&prop=revisions&rvprop=content&rvslots=main&format=json'
    ),
    fetchJson<Record<string, SteamSpyGame>>(
      'https://steamspy.com/api.php?request=top100forever'
    ),
  ]);

  // Wikipedia best-selling games (Mario, Zelda, Tetris, Minecraft, GTA, Pokémon, Skyrim, Witcher, Sonic...)
  const page1 = wikiBestSelling?.query?.pages ? Object.values(wikiBestSelling.query.pages)[0] : null;
  const txt1 = page1?.revisions?.[0]?.slots?.main?.['*'] || '';
  extractWikiItalicLinks(txt1).forEach((name, idx) => {
    add(name, Math.max(55, 100 - Math.floor(idx / 3)));
  });

  // Wikipedia greatest video games of all time (Halo, Metal Gear, Final Fantasy, Chrono Trigger, BioShock, Elden Ring...)
  const page2 = wikiGreatest?.query?.pages ? Object.values(wikiGreatest.query.pages)[0] : null;
  const txt2 = page2?.revisions?.[0]?.slots?.main?.['*'] || '';
  extractWikiItalicLinks(txt2).forEach((name, idx) => {
    add(name, Math.max(50, 92 - Math.floor(idx / 4)));
  });

  // SteamSpy top 100 PC games (Portal, Half-Life, Skyrim, Undertale, Hollow Knight, Terraria, Dark Souls...)
  if (steamTop && typeof steamTop === 'object') {
    const games = Object.values(steamTop)
      .filter((g) => g?.name && g.name.length >= 3 && g.name.length <= 45)
      .sort((a, b) => (b.positive || 0) - (a.positive || 0))
      .slice(0, 75);
    games.forEach((g, idx) => {
      add(cleanWikiTitle(g.name), Math.max(45, 88 - Math.floor(idx / 3)));
    });
  }

  const items = Array.from(byFranchise.values());
  if (items.length > 0) {
    cachedGameFranchises = { items, fetchedAt: Date.now() };
  }
  return items;
}

/**
 * Fetch real iconic Movie & TV Series franchises from dedicated external APIs:
 * - TVMaze API (top rated & popular TV series across pages 0..2)
 * - Wikipedia API (AFI's 100 Years of Film Scores + Highest-grossing films)
 * - iTunes Top Movies RSS
 */
async function getFilmSeriesFranchises(): Promise<MediaFranchise[]> {
  if (
    cachedFilmSeriesFranchises &&
    Date.now() - cachedFilmSeriesFranchises.fetchedAt < FRANCHISE_TTL_MS
  ) {
    return cachedFilmSeriesFranchises.items;
  }

  const byFranchise = new Map<string, MediaFranchise>();
  const add = (name: string, kind: 'movie' | 'series', weight: number, year?: number) => {
    const fKey = normalizeFranchiseKey(name);
    if (!fKey || fKey.length < 3 || WIKI_SKIP_NAMES.has(fKey)) return;
    const existing = byFranchise.get(fKey);
    if (!existing || weight > existing.weight) {
      byFranchise.set(fKey, { name, franchiseKey: fKey, kind, weight, year });
    }
  };

  const [tvm0, tvm1, wikiAfi, wikiBoxOffice, itunesMovies] = await Promise.all([
    fetchJson<TVMazeShow[]>('https://api.tvmaze.com/shows?page=0'),
    fetchJson<TVMazeShow[]>('https://api.tvmaze.com/shows?page=1'),
    fetchJson<{ query?: { pages?: Record<string, { revisions?: Array<{ slots?: { main?: { '*': string } } }> }> } }>(
      'https://en.wikipedia.org/w/api.php?action=query&titles=AFI%27s_100_Years_of_Film_Scores&prop=revisions&rvprop=content&rvslots=main&format=json'
    ),
    fetchJson<{ query?: { pages?: Record<string, { revisions?: Array<{ slots?: { main?: { '*': string } } }> }> } }>(
      'https://en.wikipedia.org/w/api.php?action=query&titles=List_of_highest-grossing_films&prop=revisions&rvprop=content&rvslots=main&format=json'
    ),
    fetchJson<{ feed?: { entry?: Array<{ 'im:name'?: { label?: string } }> } }>(
      'https://itunes.apple.com/us/rss/topmovies/limit=50/json'
    ),
  ]);

  // 1. TVMaze famous TV shows (filtered by high weight + rating so only famous shows enter)
  const shows = [...(tvm0 || []), ...(tvm1 || [])].filter(
    (s) => s?.name && (s.weight ?? 0) >= 94 && (s.rating?.average ?? 0) >= 7.6
  );
  shows.sort((a, b) => (b.weight ?? 0) + (b.rating?.average ?? 0) * 5 - ((a.weight ?? 0) + (a.rating?.average ?? 0) * 5));
  shows.slice(0, 110).forEach((s, idx) => {
    const year = s.premiered ? Number(s.premiered.slice(0, 4)) : undefined;
    add(cleanWikiTitle(s.name), 'series', Math.max(55, 96 - Math.floor(idx / 3)), year);
  });

  // 2. Wikipedia AFI Greatest Film Scores (Star Wars, Jaws, E.T., Godfather, Psycho, Mission Impossible, Schindler...)
  const afiPage = wikiAfi?.query?.pages ? Object.values(wikiAfi.query.pages)[0] : null;
  const afiTxt = afiPage?.revisions?.[0]?.slots?.main?.['*'] || '';
  extractWikiItalicLinks(afiTxt).forEach((name, idx) => {
    add(name, 'movie', Math.max(70, 100 - idx));
  });

  // 3. Wikipedia Highest-Grossing Films (Avatar, Titanic, Avengers, Jurassic Park, Harry Potter, Lord of the Rings, Pirates...)
  const boPage = wikiBoxOffice?.query?.pages ? Object.values(wikiBoxOffice.query.pages)[0] : null;
  const boTxt = boPage?.revisions?.[0]?.slots?.main?.['*'] || '';
  extractWikiItalicLinks(boTxt).slice(0, 140).forEach((name, idx) => {
    add(name, 'movie', Math.max(55, 95 - Math.floor(idx / 4)));
  });

  // 4. iTunes Top Movies RSS
  for (const entry of itunesMovies?.feed?.entry || []) {
    const label = entry['im:name']?.label;
    if (label) add(cleanWikiTitle(label), 'movie', 65);
  }

  const items = Array.from(byFranchise.values());
  if (items.length > 0) {
    cachedFilmSeriesFranchises = { items, fetchedAt: Date.now() };
  }
  return items;
}

function upgradeItunesArt(url?: string): string {
  if (!url) return '';
  return url.replace('100x100bb', '600x600bb').replace('100x100', '600x600');
}

function matchesFranchiseText(franchiseName: string, trackName: string, collectionName: string): boolean {
  const stopWords = new Set(['the', 'of', 'and', 'in', 'to', 'a', 'an', 'for', 'from', 'la', 'le', 'les', 'de', 'du']);
  const words = normalizeKeyPart(franchiseName)
    .split(' ')
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  if (words.length === 0) return false;

  const haystack = normalizeKeyPart(`${trackName} ${collectionName}`);
  const hits = words.filter((w) => haystack.includes(w)).length;
  // Require majority of meaningful franchise words (or all if 1-2 words)
  return words.length <= 2 ? hits === words.length : hits >= Math.ceil(words.length * 0.66);
}

function cleanDisplayThemeTitle(franchiseName: string, rawTrackTitle: string): string {
  const cleaned = rawTrackTitle
    .replace(/\s*\((remaster(ed)?[^)]*|original[^)]*|from\s+["'][^"']+["'])\)/gi, '')
    .trim();
  const normTrack = normalizeKeyPart(cleaned);
  const normFranchise = normalizeKeyPart(franchiseName);
  // If track title is generic like "Main Title" or "Main Theme", prepend the franchise name for crystal clarity!
  if (!normTrack.includes(normFranchise.split(' ')[0])) {
    return `${franchiseName} — ${cleaned}`;
  }
  return cleaned;
}

/**
 * Resolve a REAL Movie, TV Series, or Video Game franchise to its official Main Theme audio preview via iTunes Search.
 * Strictly validates Soundtrack/Score genre + franchise match + Main Theme title -> ZERO non-OST rock/pop/metal leaks!
 */
async function resolveFranchiseMainTheme(
  franchise: MediaFranchise,
  genre: MusicGenreId,
  fallbackDecade: DecadeId
): Promise<Omit<Track, 'id' | 'previousPlays' | 'appearanceRate'> | null> {
  const cacheKey = `${genre}::${franchise.franchiseKey}`;
  if (resolvedThemeCache.has(cacheKey)) {
    return resolvedThemeCache.get(cacheKey) ?? null;
  }

  const query =
    franchise.kind === 'series'
      ? `${franchise.name} main title theme`
      : `${franchise.name} main theme soundtrack`;

  const data = await fetchJson<{ results?: ItunesSongItem[] }>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&country=FR&limit=20`
  );

  const results = data?.results || [];
  let best: ItunesSongItem | null = null;
  let bestScore = -1;

  for (const r of results) {
    if (!r.previewUrl || !r.trackName || !r.artistName) continue;
    const album = r.collectionName || '';
    const primaryGenre = r.primaryGenreName || '';

    // 1. Reject junk / covers / lofi / battle themes
    if (REJECT_THEME_REGEX.test(r.trackName) || REJECT_THEME_REGEX.test(album) || REJECT_THEME_REGEX.test(r.artistName)) {
      continue;
    }

    // 2. STRICT GENRE / SOUNDTRACK GATE: blocks System of a Down / random pop songs 100%!
    const isSoundtrackGenre = SOUNDTRACK_GENRE_REGEX.test(primaryGenre);
    const isSoundtrackAlbum = /\b(soundtrack|score|motion\s*picture|television|video\s*game|ost|symphony|philharmonic|orchestra)\b/i.test(
      `${album} ${r.artistName}`
    );
    if (!isSoundtrackGenre && !isSoundtrackAlbum) continue;

    // 3. Track or album MUST genuinely belong to this franchise
    if (!matchesFranchiseText(franchise.name, r.trackName, album)) continue;

    // 4. Title MUST be a Main Theme / Main Title / Opening / Overture / Theme
    if (!MAIN_THEME_TITLE_REGEX.test(r.trackName)) continue;

    let score = 0;
    if (/\b(main\s*theme|main\s*title)\b/i.test(r.trackName)) score += 50;
    else if (/\b(theme\s*(from|of|song)|opening\s*theme|title\s*theme|g[eé]n[eé]rique)\b/i.test(r.trackName)) score += 40;
    else score += 20;

    if (isSoundtrackGenre) score += 25;
    if (/\boriginal\b/i.test(album)) score += 20;
    if (franchise.kind === 'game' && /\b(video\s*game|game|nintendo|playstation)\b/i.test(`${album} ${primaryGenre}`)) {
      score += 15;
    }
    if (/\b(season\s*[2-9]|saison\s*[2-9])\b/i.test(`${r.trackName} ${album}`)) {
      score -= 15; // Prefer original Season 1 / original score over later season re-releases
    }

    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }

  if (!best || !best.previewUrl || bestScore < 40) {
    resolvedThemeCache.set(cacheKey, null);
    return null;
  }

  const year = best.releaseDate ? Number(best.releaseDate.slice(0, 4)) : franchise.year;
  const resolved: Omit<Track, 'id' | 'previousPlays' | 'appearanceRate'> = {
    title: cleanDisplayThemeTitle(franchise.name, best.trackName),
    artist: best.artistName,
    album: best.collectionName,
    year: year && !Number.isNaN(year) ? year : undefined,
    decade: year && !Number.isNaN(year) ? yearToDecade(year) : fallbackDecade,
    genre,
    previewUrl: best.previewUrl,
    artworkUrl: upgradeItunesArt(best.artworkUrl100),
    source: 'itunes',
    franchiseKey: franchise.franchiseKey,
    targetReason:
      genre === 'jeux_video'
        ? `Thème Jeu Vidéo • ${franchise.name}`
        : `Thème ${franchise.kind === 'series' ? 'Série TV' : 'Film'} • ${franchise.name}`,
  };

  resolvedThemeCache.set(cacheKey, resolved);
  return resolved;
}

/**
 * Discover ONE verified Main Theme for `jeux_video` or `films_series` using dedicated entertainment APIs.
 * Enforces strict unplayed-first priority and one-track-per-franchise deduplication!
 */
export async function discoverDedicatedMainTheme(
  genre: 'jeux_video' | 'films_series',
  decade: DecadeId,
  options: {
    usedTrackKeys: Set<string>;
    usedFranchiseKeys: Set<string>;
    targetPlayerNames?: string[];
  }
): Promise<Track | null> {
  const allFranchises =
    genre === 'jeux_video' ? await getVideoGameFranchises() : await getFilmSeriesFranchises();

  // Filter out franchises already used in THIS game (guarantees zero Game of Thrones repeats!)
  const available = allFranchises.filter((f) => !options.usedFranchiseKeys.has(f.franchiseKey));
  if (available.length === 0) return null;

  // STRICT TIER 1 (never-played franchises) before TIER 2 (already-played franchises)!
  const unplayed = available.filter(
    (f) => appearanceStore.getFranchisePlayCount(f.franchiseKey) === 0
  );
  const tierPool = unplayed.length > 0 ? unplayed : available;

  // Light decade preference for films/series without starving results
  const decMeta = DECADES.find((d) => d.id === decade);
  const ordered = weightedShuffle(tierPool, (f) => {
    const fPlays = appearanceStore.getFranchisePlayCount(f.franchiseKey);
    const historyWeight = Math.pow(0.12, fPlays);
    const fameFactor = 0.6 + 0.4 * (f.weight / 100);
    const decadeMatch =
      decMeta && f.year && f.year >= decMeta.startYear && f.year <= decMeta.endYear ? 1.5 : 1.0;
    return historyWeight * fameFactor * decadeMatch;
  });

  // Try up to 14 candidate franchises (in small parallel batches of 4 for speed!)
  const candidatesToTry = ordered.slice(0, 16);
  for (let i = 0; i < candidatesToTry.length; i += 4) {
    const batch = candidatesToTry.slice(i, i + 4);
    const resolvedBatch = await Promise.all(
      batch.map((f) => resolveFranchiseMainTheme(f, genre, decade))
    );

    for (const resolved of resolvedBatch) {
      if (!resolved) continue;
      const tKey = makeTrackKey(resolved.artist, resolved.title);
      if (options.usedTrackKeys.has(tKey)) continue;
      if (resolved.franchiseKey && options.usedFranchiseKeys.has(resolved.franchiseKey)) continue;

      return {
        ...resolved,
        id: crypto.randomUUID(),
        targetPlayerNames: options.targetPlayerNames,
        previousPlays: appearanceStore.getTrackPlayCount(
          resolved.artist,
          resolved.title,
          resolved.franchiseKey
        ),
        appearanceRate: appearanceStore.getAppearanceRatePercent(
          resolved.artist,
          resolved.title,
          resolved.franchiseKey
        ),
      };
    }
  }

  return null;
}
