import fs from 'fs';
import path from 'path';
import type { AppearanceEntry, AppearanceSnapshot } from '../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'appearance-history.json');

const TRACK_DECAY = 0.15; // Sharp decay per appearance: 100% -> 15% -> 2.25% -> 0.34%
const ARTIST_DECAY = 0.7; // Mild penalty per past appearance of the same artist
const FRANCHISE_DECAY = 0.12; // Strong decay for the whole movie/series/game franchise (blocks Season 5/7 repeats)
const MIN_WEIGHT = 0.002;

export function normalizeKeyPart(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strip edition / season / remaster / featured suffixes so "Main Title (Season 5)"
 * and "Main Title (Season 7)" or "Billie Jean - 2008 Remaster" collapse to the EXACT same canonical song key.
 */
export function stripTitleVariants(title: string): string {
  let s = title
    .replace(/\([^)]*\)/g, ' ') // Remove (...) like (Season 5), (From ...), (Remastered), (feat. ...)
    .replace(/\[[^\]]*\]/g, ' ') // Remove [...]
    .replace(/\s*[-–—]\s*(season|saison|vol\.?|volume|part|pt\.?|remaster|live|radio|single|album|original|from|edit|version|ost|soundtrack|20\d\d|19\d\d).*$/i, '')
    .replace(/\s*:\s*(season|saison|vol\.?|volume|part|pt\.?|ost|soundtrack|original).*$/i, '')
    .replace(/\b(season|saison)\s*\d+\b/gi, '')
    .replace(/\b(feat\.?|ft\.?)\s+.*$/i, '')
    .trim();
  if (!s) s = title;
  return s;
}

export function makeTrackKey(artist: string, title: string): string {
  return `${normalizeKeyPart(artist)}::${normalizeKeyPart(stripTitleVariants(title))}`;
}

export function makeArtistKey(artist: string): string {
  const primary = artist.split(/[,;&]|\bfeat\.?\b|\bft\.?\b/i)[0] || artist;
  return normalizeKeyPart(primary);
}

/**
 * Collapse sequel / season numbers so "Game of Thrones: Season 7" -> "game of thrones",
 * "The Legend of Zelda: Breath of the Wild" -> "the legend of zelda", "Super Mario Bros. 3" -> "super mario bros".
 */
export function normalizeFranchiseKey(name: string): string {
  let s = name
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .split(/\s*[:–—]\s*/)[0] // Keep base franchise name before subtitle
    .replace(/\b(season|saison|vol\.?|volume|part|pt\.?|chapter|episode)\s*\d+\b/gi, '')
    .replace(/\s+(\d+|ii|iii|iv|v|vi|vii|viii|ix|x)$/i, '')
    .trim();
  if (s.length < 3) s = name;
  return normalizeKeyPart(s);
}

/**
 * Efraimidis-Spirakis weighted random shuffle without replacement.
 * Items with higher weight appear earlier with proportionally higher probability.
 */
export function weightedShuffle<T>(items: T[], getWeight: (item: T) => number): T[] {
  return items
    .map((item) => {
      const w = Math.max(MIN_WEIGHT, getWeight(item));
      const u = Math.max(1e-9, Math.random());
      const score = Math.pow(u, 1 / w);
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

class AppearanceStore {
  private tracks: AppearanceSnapshot['tracks'] = {};
  private artists: AppearanceSnapshot['artists'] = {};
  private franchises: Record<string, number> = {};

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(DATA_FILE)) return;
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<AppearanceSnapshot>;
      if (parsed && typeof parsed === 'object') {
        if (parsed.tracks && typeof parsed.tracks === 'object') {
          this.tracks = parsed.tracks;
        }
        if (parsed.artists && typeof parsed.artists === 'object') {
          this.artists = parsed.artists;
        }
        if (parsed.franchises && typeof parsed.franchises === 'object') {
          this.franchises = parsed.franchises;
        }
      }
    } catch {
      // Ignore corrupt or unavailable disk file
    }
  }

  private saveToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(
        DATA_FILE,
        JSON.stringify(
          { tracks: this.tracks, artists: this.artists, franchises: this.franchises },
          null,
          2
        ),
        'utf-8'
      );
    } catch {
      // Safe fallback on read-only filesystems
    }
  }

  getTrackPlayCount(artist: string, title: string, franchiseKey?: string): number {
    const tCount = this.tracks[makeTrackKey(artist, title)]?.count ?? 0;
    const fCount = franchiseKey ? this.franchises[normalizeFranchiseKey(franchiseKey)] ?? 0 : 0;
    return Math.max(tCount, fCount);
  }

  getLastPlayedAt(artist: string, title: string): number {
    return this.tracks[makeTrackKey(artist, title)]?.lastPlayedAt ?? 0;
  }

  getArtistPlayCount(artist: string): number {
    return this.artists[makeArtistKey(artist)] ?? 0;
  }

  getFranchisePlayCount(franchiseKey?: string): number {
    if (!franchiseKey) return 0;
    return this.franchises[normalizeFranchiseKey(franchiseKey)] ?? 0;
  }

  /**
   * Compute selection weight in (MIN_WEIGHT..1.0].
   */
  getWeight(artist: string, title: string, franchiseKey?: string): number {
    const trackCount = this.tracks[makeTrackKey(artist, title)]?.count ?? 0;
    const artistCount = this.getArtistPlayCount(artist);
    const franchiseCount = this.getFranchisePlayCount(franchiseKey);

    const trackFactor = Math.pow(TRACK_DECAY, trackCount);
    const franchiseFactor = Math.pow(FRANCHISE_DECAY, franchiseCount);
    const artistFactor = Math.pow(ARTIST_DECAY, Math.min(artistCount, 5));
    return Math.max(MIN_WEIGHT, trackFactor * franchiseFactor * artistFactor);
  }

  /**
   * Effective appearance rate as a human-friendly percentage (e.g. 100, 15, 10.5, 2.3).
   */
  getAppearanceRatePercent(artist: string, title: string, franchiseKey?: string): number {
    const w = this.getWeight(artist, title, franchiseKey);
    return Math.round(w * 1000) / 10;
  }

  /**
   * Record that a track (and optionally its movie/series/game franchise) has been cited/played.
   */
  recordPlay(artist: string, title: string, franchiseKey?: string) {
    const tKey = makeTrackKey(artist, title);
    const aKey = makeArtistKey(artist);
    if (!tKey || !aKey) return;

    const existing = this.tracks[tKey];
    this.tracks[tKey] = {
      artist,
      title,
      count: (existing?.count ?? 0) + 1,
      lastPlayedAt: Date.now(),
    };
    this.artists[aKey] = (this.artists[aKey] ?? 0) + 1;

    if (franchiseKey) {
      const fKey = normalizeFranchiseKey(franchiseKey);
      if (fKey) {
        this.franchises[fKey] = (this.franchises[fKey] ?? 0) + 1;
      }
    }

    this.saveToDisk();
  }

  /**
   * Merge history synced from the GM's browser localStorage so counts survive Render restarts.
   */
  mergeSnapshot(snapshot?: Partial<AppearanceSnapshot> | null) {
    if (!snapshot || typeof snapshot !== 'object') return;
    let changed = false;

    if (snapshot.tracks && typeof snapshot.tracks === 'object') {
      for (const [key, entry] of Object.entries(snapshot.tracks)) {
        if (!entry || typeof entry.count !== 'number' || entry.count <= 0) continue;
        // Re-canonicalize key so legacy snapshots also benefit from variant stripping
        const canonicalKey =
          entry.artist && entry.title ? makeTrackKey(entry.artist, entry.title) : key;
        const cur = this.tracks[canonicalKey];
        if (!cur || entry.count > cur.count) {
          this.tracks[canonicalKey] = {
            artist: entry.artist || cur?.artist || '',
            title: entry.title || cur?.title || '',
            count: Math.max(cur?.count ?? 0, Math.floor(entry.count)),
            lastPlayedAt: Math.max(cur?.lastPlayedAt ?? 0, entry.lastPlayedAt ?? Date.now()),
          };
          changed = true;
        }
      }
    }

    if (snapshot.artists && typeof snapshot.artists === 'object') {
      for (const [aKey, count] of Object.entries(snapshot.artists)) {
        if (typeof count !== 'number' || count <= 0) continue;
        const cur = this.artists[aKey] ?? 0;
        if (count > cur) {
          this.artists[aKey] = Math.floor(count);
          changed = true;
        }
      }
    }

    if (snapshot.franchises && typeof snapshot.franchises === 'object') {
      for (const [fKey, count] of Object.entries(snapshot.franchises)) {
        if (typeof count !== 'number' || count <= 0) continue;
        const norm = normalizeFranchiseKey(fKey);
        const cur = this.franchises[norm] ?? 0;
        if (count > cur) {
          this.franchises[norm] = Math.floor(count);
          changed = true;
        }
      }
    }

    if (changed) {
      this.saveToDisk();
    }
  }

  reset() {
    this.tracks = {};
    this.artists = {};
    this.franchises = {};
    this.saveToDisk();
  }

  getStats(): {
    totalPlayedTracks: number;
    recentPlayed: AppearanceEntry[];
    snapshot: AppearanceSnapshot;
  } {
    const entries: AppearanceEntry[] = Object.values(this.tracks)
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
      .slice(0, 40)
      .map((e) => ({
        artist: e.artist,
        title: e.title,
        count: e.count,
        lastPlayedAt: e.lastPlayedAt,
        appearanceRate: this.getAppearanceRatePercent(e.artist, e.title),
      }));

    return {
      totalPlayedTracks: Object.keys(this.tracks).length,
      recentPlayed: entries,
      snapshot: {
        tracks: { ...this.tracks },
        artists: { ...this.artists },
        franchises: { ...this.franchises },
      },
    };
  }
}

export const appearanceStore = new AppearanceStore();
