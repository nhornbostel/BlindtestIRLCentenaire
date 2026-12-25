import fs from 'fs';
import path from 'path';
import type { AppearanceEntry, AppearanceSnapshot } from '../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'appearance-history.json');

const TRACK_DECAY = 0.25; // Each past appearance divides track probability by 4 (100% -> 25% -> 6.25% -> 1.56%)
const ARTIST_DECAY = 0.7; // Mild penalty per past appearance of the same artist
const MIN_WEIGHT = 0.005; // Floor so small catalogs can still produce tracks

export function normalizeKeyPart(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function makeTrackKey(artist: string, title: string): string {
  return `${normalizeKeyPart(artist)}::${normalizeKeyPart(title)}`;
}

export function makeArtistKey(artist: string): string {
  return normalizeKeyPart(artist);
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
        JSON.stringify({ tracks: this.tracks, artists: this.artists }, null, 2),
        'utf-8'
      );
    } catch {
      // Safe fallback on read-only filesystems
    }
  }

  getTrackPlayCount(artist: string, title: string): number {
    return this.tracks[makeTrackKey(artist, title)]?.count ?? 0;
  }

  getArtistPlayCount(artist: string): number {
    return this.artists[makeArtistKey(artist)] ?? 0;
  }

  /**
   * Compute selection weight in (MIN_WEIGHT..1.0].
   */
  getWeight(artist: string, title: string): number {
    const trackCount = this.getTrackPlayCount(artist, title);
    const artistCount = this.getArtistPlayCount(artist);
    const trackFactor = Math.pow(TRACK_DECAY, trackCount);
    const artistFactor = Math.pow(ARTIST_DECAY, Math.min(artistCount, 5));
    return Math.max(MIN_WEIGHT, trackFactor * artistFactor);
  }

  /**
   * Effective appearance rate as a human-friendly percentage (e.g. 100, 25, 17.5, 6.3).
   */
  getAppearanceRatePercent(artist: string, title: string): number {
    const w = this.getWeight(artist, title);
    return Math.round(w * 1000) / 10;
  }

  /**
   * Record that a track has been cited/played in a round, decreasing its future probability.
   */
  recordPlay(artist: string, title: string) {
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
        const cur = this.tracks[key];
        if (!cur || entry.count > cur.count) {
          this.tracks[key] = {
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

    if (changed) {
      this.saveToDisk();
    }
  }

  reset() {
    this.tracks = {};
    this.artists = {};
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
      },
    };
  }
}

export const appearanceStore = new AppearanceStore();
