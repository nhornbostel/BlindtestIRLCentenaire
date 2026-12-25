import type { DecadeId, MusicGenreId, Track } from '../shared/types.js';
import { DECADES } from '../shared/types.js';

interface ItunesResult {
  trackId: number;
  trackName: string;
  artistName: string;
  collectionName?: string;
  releaseDate?: string;
  previewUrl?: string;
  artworkUrl100?: string;
  primaryGenreName?: string;
}

interface DeezerResult {
  id: number;
  title: string;
  artist?: { name: string };
  album?: { title: string; cover_xl?: string; cover_big?: string; cover_medium?: string };
  preview?: string;
}

const JUNK_REGEX = /\b(karaoke|tribute|instrumental|cover|lullaby|ringtone|8-bit|piano version|acoustic cover|backing track|made famous|originally performed)\b/i;

// Simple in-memory cache so repeated lookups are instantaneous
const lookupCache = new Map<string, ResolvedPreview | null>();

export interface ResolvedPreview {
  title: string;
  artist: string;
  album?: string;
  year?: number;
  previewUrl: string;
  artworkUrl: string;
  source: 'itunes' | 'deezer';
}

function normalizeStr(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreMatch(itemArtist: string, itemTitle: string, wantArtist: string, wantTitle: string): number {
  const aNorm = normalizeStr(itemArtist);
  const tNorm = normalizeStr(itemTitle);
  const waNorm = normalizeStr(wantArtist);
  const wtNorm = normalizeStr(wantTitle);

  if (JUNK_REGEX.test(itemTitle) || JUNK_REGEX.test(itemArtist)) return -100;

  let score = 0;
  if (aNorm === waNorm) score += 50;
  else if (aNorm.includes(waNorm) || waNorm.includes(aNorm)) score += 30;
  else {
    // Word overlap
    const words = waNorm.split(' ').filter((w) => w.length > 2);
    const hits = words.filter((w) => aNorm.includes(w)).length;
    if (words.length > 0) score += Math.round((hits / words.length) * 25);
  }

  if (tNorm === wtNorm) score += 50;
  else if (tNorm.startsWith(wtNorm) || tNorm.includes(wtNorm)) score += 35;
  else {
    const words = wtNorm.split(' ').filter((w) => w.length > 2);
    const hits = words.filter((w) => tNorm.includes(w)).length;
    if (words.length > 0) score += Math.round((hits / words.length) * 25);
  }

  // Slight penalty for live/remix versions unless requested
  if (/\b(live|remix|club mix|dub)\b/i.test(itemTitle) && !/\b(live|remix)\b/i.test(wantTitle)) {
    score -= 12;
  }

  return score;
}

function upgradeArtwork(url?: string): string {
  if (!url) return '';
  return url.replace('100x100bb', '600x600bb').replace('100x100', '600x600');
}

async function fetchWithTimeout(url: string, timeoutMs = 6000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'BlindtestIRLCentenaire/1.0' },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function searchItunesRaw(term: string, limit = 12): Promise<ItunesResult[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&country=FR&limit=${limit}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return [];
  const data = (await res.json()) as { results?: ItunesResult[] };
  return (data.results || []).filter((r) => Boolean(r.previewUrl));
}

async function searchDeezerRaw(term: string, limit = 10): Promise<DeezerResult[]> {
  const url = `https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=${limit}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return [];
  const data = (await res.json()) as { data?: DeezerResult[] };
  return (data.data || []).filter((r) => Boolean(r.preview));
}

/**
 * Resolve a specific artist + title seed to an official 30s preview (iTunes first, Deezer fallback).
 */
export async function resolveTrackPreview(
  artist: string,
  title: string,
  fallbackYear?: number
): Promise<ResolvedPreview | null> {
  const cacheKey = `${normalizeStr(artist)}::${normalizeStr(title)}`;
  if (lookupCache.has(cacheKey)) {
    return lookupCache.get(cacheKey) ?? null;
  }

  // 1. Try iTunes Search API (reliable non-expiring m4a previews + 600x600 covers)
  try {
    const itunesResults = await searchItunesRaw(`${artist} ${title}`, 10);
    if (itunesResults.length > 0) {
      let best: ItunesResult | null = null;
      let bestScore = -999;
      for (const r of itunesResults) {
        const sc = scoreMatch(r.artistName, r.trackName, artist, title);
        if (sc > bestScore) {
          bestScore = sc;
          best = r;
        }
      }
      if (best && best.previewUrl && bestScore >= 35) {
        const year = fallbackYear || (best.releaseDate ? Number(best.releaseDate.slice(0, 4)) : undefined);
        const resolved: ResolvedPreview = {
          title: cleanTrackTitle(best.trackName, title),
          artist: best.artistName || artist,
          album: best.collectionName,
          year,
          previewUrl: best.previewUrl,
          artworkUrl: upgradeArtwork(best.artworkUrl100),
          source: 'itunes',
        };
        lookupCache.set(cacheKey, resolved);
        return resolved;
      }
    }
  } catch {
    // Fall through to Deezer
  }

  // 2. Fallback to Deezer API
  try {
    const deezerResults = await searchDeezerRaw(`${artist} ${title}`, 8);
    if (deezerResults.length > 0) {
      let best: DeezerResult | null = null;
      let bestScore = -999;
      for (const r of deezerResults) {
        const sc = scoreMatch(r.artist?.name || '', r.title, artist, title);
        if (sc > bestScore) {
          bestScore = sc;
          best = r;
        }
      }
      if (best && best.preview && bestScore >= 30) {
        const resolved: ResolvedPreview = {
          title: cleanTrackTitle(best.title, title),
          artist: best.artist?.name || artist,
          album: best.album?.title,
          year: fallbackYear,
          previewUrl: best.preview,
          artworkUrl: best.album?.cover_xl || best.album?.cover_big || best.album?.cover_medium || '',
          source: 'deezer',
        };
        lookupCache.set(cacheKey, resolved);
        return resolved;
      }
    }
  } catch {
    // Ignore
  }

  lookupCache.set(cacheKey, null);
  return null;
}

/**
 * Clean verbose remaster/edition suffixes while keeping the recognizable song title.
 */
function cleanTrackTitle(apiTitle: string, seedTitle?: string): string {
  const cleaned = apiTitle
    .replace(/\s*[-–]\s*(\d{4}\s*)?(remaster(ed)?|radio edit|single version|album version|original mix).*$/i, '')
    .replace(/\s*\((remaster(ed)?[^)]*|radio edit|album version|original[^)]*|from\s+["'][^"']+["'])\)/gi, '')
    .trim();
  if (cleaned.length > 0 && cleaned.length < 70) return cleaned;
  return seedTitle || apiTitle;
}

/**
 * Fetch top recognizable tracks for a player's favorite artist directly from iTunes / Deezer.
 */
export async function searchArtistTopTracks(
  artistName: string,
  limit = 6
): Promise<ResolvedPreview[]> {
  const out: ResolvedPreview[] = [];
  const seenTitles = new Set<string>();

  try {
    const results = await searchItunesRaw(artistName, 18);
    const wantNorm = normalizeStr(artistName);
    for (const r of results) {
      if (!r.previewUrl) continue;
      if (JUNK_REGEX.test(r.trackName) || JUNK_REGEX.test(r.artistName)) continue;
      const aNorm = normalizeStr(r.artistName);
      if (!aNorm.includes(wantNorm) && !wantNorm.includes(aNorm)) continue;
      if (/\b(live|remix|instrumental|karaoke)\b/i.test(r.trackName)) continue;

      const cleanTitle = cleanTrackTitle(r.trackName);
      const tKey = normalizeStr(cleanTitle);
      if (seenTitles.has(tKey)) continue;
      seenTitles.add(tKey);

      out.push({
        title: cleanTitle,
        artist: r.artistName,
        album: r.collectionName,
        year: r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined,
        previewUrl: r.previewUrl,
        artworkUrl: upgradeArtwork(r.artworkUrl100),
        source: 'itunes',
      });
      if (out.length >= limit) break;
    }
  } catch {
    // Fallback to Deezer below
  }

  if (out.length === 0) {
    try {
      const results = await searchDeezerRaw(`artist:"${artistName}"`, 10);
      for (const r of results) {
        if (!r.preview) continue;
        if (JUNK_REGEX.test(r.title)) continue;
        const cleanTitle = cleanTrackTitle(r.title);
        const tKey = normalizeStr(cleanTitle);
        if (seenTitles.has(tKey)) continue;
        seenTitles.add(tKey);

        out.push({
          title: cleanTitle,
          artist: r.artist?.name || artistName,
          album: r.album?.title,
          previewUrl: r.preview,
          artworkUrl: r.album?.cover_xl || r.album?.cover_big || '',
          source: 'deezer',
        });
        if (out.length >= limit) break;
      }
    } catch {
      // Ignore
    }
  }

  return out;
}

/**
 * Interactive search for the Game Master to manually add any track to the playlist.
 */
export async function searchTracksInteractive(query: string): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const tracks: Track[] = [];
  const seen = new Set<string>();

  try {
    const itunes = await searchItunesRaw(trimmed, 15);
    for (const r of itunes) {
      if (!r.previewUrl) continue;
      if (JUNK_REGEX.test(r.trackName) || JUNK_REGEX.test(r.artistName)) continue;
      const title = cleanTrackTitle(r.trackName);
      const key = `${normalizeStr(r.artistName)}::${normalizeStr(title)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const year = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : 2000;
      const decade = yearToDecade(year);

      tracks.push({
        id: `manual-itunes-${r.trackId}-${Date.now()}`,
        title,
        artist: r.artistName,
        album: r.collectionName,
        year,
        decade,
        genre: guessGenreFromText(r.primaryGenreName || ''),
        previewUrl: r.previewUrl,
        artworkUrl: upgradeArtwork(r.artworkUrl100),
        source: 'manual',
        targetReason: 'Ajout manuel du Maître du Jeu',
      });
    }
  } catch {
    // Fallback to Deezer
  }

  if (tracks.length < 5) {
    try {
      const dz = await searchDeezerRaw(trimmed, 10);
      for (const r of dz) {
        if (!r.preview) continue;
        const artist = r.artist?.name || 'Artiste inconnu';
        const title = cleanTrackTitle(r.title);
        const key = `${normalizeStr(artist)}::${normalizeStr(title)}`;
        if (seen.has(key)) continue;
        seen.add(key);

        tracks.push({
          id: `manual-deezer-${r.id}-${Date.now()}`,
          title,
          artist,
          album: r.album?.title,
          decade: '2000s',
          genre: 'pop_intl',
          previewUrl: r.preview,
          artworkUrl: r.album?.cover_xl || r.album?.cover_big || '',
          source: 'manual',
          targetReason: 'Ajout manuel du Maître du Jeu',
        });
      }
    } catch {
      // Ignore
    }
  }

  return tracks.slice(0, 15);
}

export function yearToDecade(year?: number): DecadeId {
  if (!year || Number.isNaN(year)) return '1990s';
  for (const d of DECADES) {
    if (year >= d.startYear && year <= d.endYear) return d.id;
  }
  return year < 1940 ? '1940s' : '2020s';
}

function guessGenreFromText(text: string): MusicGenreId {
  const s = text.toLowerCase();
  if (s.includes('metal') || s.includes('hard rock')) return 'metal';
  if (s.includes('rock') || s.includes('alternative')) return 'rock';
  if (s.includes('hip-hop') || s.includes('rap')) return 'rap_hiphop';
  if (s.includes('r&b') || s.includes('soul')) return 'rnb_soul';
  if (s.includes('electronic') || s.includes('dance') || s.includes('house') || s.includes('techno')) return 'electro';
  if (s.includes('classical') || s.includes('opera') || s.includes('classique')) return 'classique';
  if (s.includes('jazz') || s.includes('blues') || s.includes('swing')) return 'jazz_blues';
  if (s.includes('country') || s.includes('folk')) return 'country_folk';
  if (s.includes('french') || s.includes('chanson') || s.includes('variété')) return 'variete_fr';
  if (s.includes('anime') || s.includes('disney') || s.includes('children')) return 'dessins_animes';
  if (s.includes('video game') || s.includes('gaming')) return 'jeux_video';
  if (s.includes('musical') || s.includes('broadway')) return 'comedies_musicales';
  if (s.includes('soundtrack') || s.includes('film') || s.includes('tv')) return 'films_series';
  if (s.includes('reggae') || s.includes('dub')) return 'reggae';
  if (s.includes('latin') || s.includes('salsa')) return 'latino_soleil';
  if (s.includes('disco') || s.includes('funk')) return 'disco_funk';
  return 'pop_intl';
}
