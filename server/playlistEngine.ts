import crypto from 'crypto';
import type {
  DecadeId,
  MusicGenreId,
  Player,
  TasteBucketSummary,
  Track,
} from '../shared/types.js';
import { DECADES, GENRES, deriveDecadesFromAge } from '../shared/types.js';
import { searchArtistTopTracks, yearToDecade } from './musicApi.js';
import {
  appearanceStore,
  makeTrackKey,
  normalizeFranchiseKey,
  weightedShuffle,
} from './appearanceStore.js';
import { discoverTrackForBucket } from './dynamicDiscovery.js';

interface WeightedBucket {
  key: string;
  genre: MusicGenreId;
  decade: DecadeId;
  weight: number;
  playerNames: Set<string>;
}

/**
 * Compute exact proportional weights across all players.
 * Example: 5 players pick Variété FR + 80s, 1 player picks Métal + 90s ->
 * Variété FR 80s gets 5/6 (~83.3%) and Métal 90s gets 1/6 (~16.7%).
 */
export function computeTasteBreakdown(players: Player[], totalRounds: number): TasteBucketSummary[] {
  if (players.length === 0) return [];

  const buckets = new Map<string, WeightedBucket>();

  for (const player of players) {
    const genres: MusicGenreId[] = player.genres.length > 0 ? player.genres : ['variete_fr', 'pop_intl'];
    const decades: DecadeId[] =
      player.decades.length > 0 ? player.decades : deriveDecadesFromAge(player.age);

    // Each player contributes a total weight of 1.0 split across their genres & decades.
    // Timeless genres (e.g. Classique) don't multiply across decades so their share stays fair!
    const perGenreWeight = 1 / genres.length;

    for (const genre of genres) {
      const isTimeless = Boolean(GENRES.find((g) => g.id === genre)?.timeless);
      const targetDecades: DecadeId[] = isTimeless ? ['1940s'] : decades;
      const perComboWeight = perGenreWeight / targetDecades.length;

      for (const decade of targetDecades) {
        const key = `${genre}::${decade}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            key,
            genre,
            decade,
            weight: 0,
            playerNames: new Set(),
          };
          buckets.set(key, bucket);
        }
        bucket.weight += perComboWeight;
        bucket.playerNames.add(player.name);
      }
    }
  }

  const totalWeight = Array.from(buckets.values()).reduce((sum, b) => sum + b.weight, 0) || 1;

  // Largest Remainder apportionment (Hamilton method) for display & fixed-round planning
  const rawAllocations = Array.from(buckets.values()).map((b) => {
    const exactQuota = (b.weight / totalWeight) * totalRounds;
    const base = Math.floor(exactQuota);
    return {
      bucket: b,
      exactQuota,
      planned: base,
      remainder: exactQuota - base,
      percentage: Math.round((b.weight / totalWeight) * 1000) / 10,
    };
  });

  let assigned = rawAllocations.reduce((s, a) => s + a.planned, 0);
  const byRemainder = [...rawAllocations].sort((a, b) => b.remainder - a.remainder);
  let idx = 0;
  while (assigned < totalRounds && byRemainder.length > 0) {
    byRemainder[idx % byRemainder.length].planned += 1;
    assigned += 1;
    idx += 1;
  }

  return rawAllocations
    .sort((a, b) => b.bucket.weight - a.bucket.weight)
    .map((a) => ({
      genre: a.bucket.genre,
      decade: a.bucket.decade,
      weight: Math.round(a.bucket.weight * 100) / 100,
      percentage: a.percentage,
      plannedTracks: a.planned,
      playerNames: Array.from(a.bucket.playerNames),
    }));
}

interface DeficitBucket {
  genre: MusicGenreId;
  decade: DecadeId;
  share: number; // Normalized 0..1
  deficit: number; // Smooth proportional deficit scheduler
  playerNames: string[];
}

/**
 * Stateful rolling generator that produces one proportionally targeted dynamic track at a time.
 * Works identically for fixed-length games AND infinite mode!
 */
export class DynamicPlaylistSession {
  private players: Player[];
  private buckets: DeficitBucket[];
  private usedTrackKeys = new Set<string>();
  private usedFranchiseKeys = new Set<string>();
  private usedArtistsCount = new Map<string, number>();
  private lastArtist: string | undefined;
  private lastGenre: MusicGenreId | undefined;
  private generatedCount = 0;
  private favPlayerCursor = 0;

  constructor(players: Player[], breakdown: TasteBucketSummary[]) {
    this.players = [...players];
    const totalWeight = breakdown.reduce((s, b) => s + b.weight, 0) || 1;
    this.buckets = breakdown.map((b) => ({
      genre: b.genre,
      decade: b.decade,
      share: b.weight / totalWeight,
      // Tiny random jitter breaks exact ties differently each game while keeping exact long-run ratios
      deficit: Math.random() * 0.15,
      playerNames: b.playerNames,
    }));
  }

  registerExistingTrack(track: Track) {
    this.usedTrackKeys.add(makeTrackKey(track.artist, track.title));
    if (track.franchiseKey) {
      this.usedFranchiseKeys.add(normalizeFranchiseKey(track.franchiseKey));
    }
    const aKey = track.artist.toLowerCase();
    this.usedArtistsCount.set(aKey, (this.usedArtistsCount.get(aKey) || 0) + 1);
    this.lastArtist = track.artist;
    this.lastGenre = track.genre;
  }

  /**
   * Pick the next (genre, decade) bucket using smooth weighted deficit scheduling.
   * Guarantees exact proportionality over any window (e.g., 5/6 Variété 80s + 1/6 Métal)
   * while naturally avoiding repeating the exact same genre back-to-back when alternatives exist.
   */
  private pickNextBucket(): DeficitBucket | null {
    if (this.buckets.length === 0) return null;

    // Advance every bucket by its proportional share
    for (const b of this.buckets) {
      b.deficit += b.share;
    }

    // Choose bucket with highest deficit (slight tie-break bonus if different from lastGenre)
    let best = this.buckets[0];
    let bestScore = -Infinity;
    for (const b of this.buckets) {
      const varietyBonus = this.buckets.length > 1 && b.genre !== this.lastGenre ? 0.08 : 0;
      const score = b.deficit + varietyBonus;
      if (score > bestScore) {
        bestScore = score;
        best = b;
      }
    }

    best.deficit -= 1;
    return best;
  }

  /**
   * Generate ONE fresh track live from Deezer / iTunes APIs for the next round.
   */
  async generateNextTrack(): Promise<Track | null> {
    this.generatedCount += 1;

    // Every ~4 rounds, weave in a track from a player's favorite artist(s) if any were specified
    const playersWithFavs = this.players.filter((p) => p.favoriteArtists.length > 0);
    if (playersWithFavs.length > 0 && this.generatedCount % 4 === 2) {
      const player = playersWithFavs[this.favPlayerCursor % playersWithFavs.length];
      this.favPlayerCursor += 1;
      const favArtist =
        player.favoriteArtists[Math.floor(Math.random() * player.favoriteArtists.length)];
      const favTrack = await this.tryGenerateFavoriteArtistTrack(player, favArtist);
      if (favTrack) {
        this.registerExistingTrack(favTrack);
        return favTrack;
      }
    }

    // Standard weighted proportional bucket discovery
    const primary = this.pickNextBucket();
    if (!primary) return null;

    const tryOrder = [
      primary,
      ...this.buckets.filter((b) => b !== primary).sort((a, b) => b.share - a.share),
    ];

    for (const bucket of tryOrder) {
      const track = await discoverTrackForBucket(bucket.genre, bucket.decade, {
        usedTrackKeys: this.usedTrackKeys,
        usedFranchiseKeys: this.usedFranchiseKeys,
        usedArtistsCount: this.usedArtistsCount,
        lastArtist: this.lastArtist,
        targetPlayerNames: bucket.playerNames,
      });

      if (track) {
        this.registerExistingTrack(track);
        return track;
      }
    }

    return null;
  }

  private async tryGenerateFavoriteArtistTrack(
    player: Player,
    favArtist: string
  ): Promise<Track | null> {
    const found = await searchArtistTopTracks(favArtist, 10);
    const unused = found.filter(
      (f) => !this.usedTrackKeys.has(makeTrackKey(f.artist, f.title))
    );
    if (unused.length === 0) return null;

    const unplayed = unused.filter(
      (f) => appearanceStore.getTrackPlayCount(f.artist, f.title) === 0
    );
    const pool = unplayed.length > 0 ? unplayed : unused;
    const picked = weightedShuffle(pool, (f) =>
      appearanceStore.getWeight(f.artist, f.title)
    )[0];
    if (!picked) return null;

    return {
      id: crypto.randomUUID(),
      title: picked.title,
      artist: picked.artist,
      album: picked.album,
      year: picked.year,
      decade: yearToDecade(picked.year),
      genre: player.genres[0] || 'pop_intl',
      previewUrl: picked.previewUrl,
      artworkUrl: picked.artworkUrl,
      source: picked.source,
      targetReason: `Artiste coup de cœur (${player.name})`,
      targetPlayerNames: [player.name],
      previousPlays: appearanceStore.getTrackPlayCount(picked.artist, picked.title),
      appearanceRate: appearanceStore.getAppearanceRatePercent(picked.artist, picked.title),
    };
  }
}

export function getDecadeLabel(id: DecadeId): string {
  return DECADES.find((d) => d.id === id)?.label || id;
}
