import crypto from 'crypto';
import type {
  DecadeId,
  MusicGenreId,
  Player,
  TasteBucketSummary,
  Track,
} from '../shared/types.js';
import { DECADES, GENRES, deriveDecadesFromAge } from '../shared/types.js';
import { MUSIC_CATALOG, type CatalogSeed } from './musicCatalog.js';
import { resolveTrackPreview, searchArtistTopTracks, yearToDecade } from './musicApi.js';
import { appearanceStore, makeTrackKey, weightedShuffle } from './appearanceStore.js';

interface WeightedBucket {
  key: string;
  genre: MusicGenreId;
  decade: DecadeId;
  weight: number;
  playerNames: Set<string>;
}

const DECADE_ORDER: DecadeId[] = DECADES.map((d) => d.id);

function getGenreLabel(id: MusicGenreId): string {
  return GENRES.find((g) => g.id === id)?.shortLabel || id;
}

function isTimelessGenre(id: MusicGenreId): boolean {
  return Boolean(GENRES.find((g) => g.id === id)?.timeless);
}

function formatBucketReason(genre: MusicGenreId, decade: DecadeId): string {
  if (isTimelessGenre(genre)) return `${getGenreLabel(genre)} • Intemporel`;
  return `${getGenreLabel(genre)} • ${getDecadeLabel(decade)}`;
}

function getDecadeLabel(id: DecadeId): string {
  return DECADES.find((d) => d.id === id)?.label || id;
}

/**
 * Compute exact proportional weights across all players.
 * Example: 5 players pick Variété FR + 80s, 1 player picks Métal + 90s ->
 * Variété FR 80s gets 5/6 (~83.3%) and Métal 90s gets 1/6 (~16.7%).
 * Uses Largest Remainder (Hamilton) apportionment so track counts sum to exactly totalRounds.
 */
export function computeTasteBreakdown(players: Player[], totalRounds: number): TasteBucketSummary[] {
  if (players.length === 0) return [];

  const buckets = new Map<string, WeightedBucket>();

  for (const player of players) {
    const genres: MusicGenreId[] = player.genres.length > 0 ? player.genres : ['variete_fr', 'pop_intl'];
    const decades: DecadeId[] =
      player.decades.length > 0 ? player.decades : deriveDecadesFromAge(player.age);

    // Each player contributes a total weight of 1.0 split equally across their (genre x decade) combinations
    const combosCount = genres.length * decades.length;
    const perComboWeight = 1 / combosCount;

    for (const genre of genres) {
      for (const decade of decades) {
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

  // Largest Remainder apportionment (Hamilton method)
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

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Find candidate seeds for a target (genre, decade), ordered by weighted random selection
 * so previously played songs have sharply reduced appearance probability.
 */
function getCandidateSeedsForBucket(
  genre: MusicGenreId,
  decade: DecadeId,
  usedKeys: Set<string>
): CatalogSeed[] {
  const seedKey = (s: CatalogSeed) => makeTrackKey(s.artist, s.title);
  const notUsed = (s: CatalogSeed) => !usedKeys.has(seedKey(s));
  const seedWeight = (s: CatalogSeed) => appearanceStore.getWeight(s.artist, s.title);

  // 1. Exact genre + exact decade (weighted by appearance history)
  const exact = weightedShuffle(
    MUSIC_CATALOG.filter((s) => s.genre === genre && s.decade === decade && notUsed(s)),
    seedWeight
  );

  // 2. Exact genre + adjacent decades (±1)
  const targetIdx = DECADE_ORDER.indexOf(decade);
  const adjacent = weightedShuffle(
    MUSIC_CATALOG.filter((s) => {
      if (s.genre !== genre || s.decade === decade || !notUsed(s)) return false;
      const dIdx = DECADE_ORDER.indexOf(s.decade);
      return Math.abs(dIdx - targetIdx) <= 1;
    }),
    seedWeight
  );

  // 3. Exact genre any decade
  const sameGenre = weightedShuffle(
    MUSIC_CATALOG.filter((s) => s.genre === genre && notUsed(s)),
    seedWeight
  ).filter((s) => !exact.includes(s) && !adjacent.includes(s));

  // 4. Same decade any genre (useful for e.g. 1940s + electro edge case)
  const sameDecade = weightedShuffle(
    MUSIC_CATALOG.filter((s) => s.decade === decade && s.genre !== genre && notUsed(s)),
    seedWeight
  );

  return [...exact, ...adjacent, ...sameGenre, ...sameDecade];
}

/**
 * Interleave tracks so the same artist or identical genre/decade doesn't clump awkwardly back-to-back.
 */
function smartShuffleTracks(tracks: Track[]): Track[] {
  const remaining = shuffle(tracks);
  const ordered: Track[] = [];

  while (remaining.length > 0) {
    const last = ordered[ordered.length - 1];
    let pickIdx = 0;

    if (last) {
      // Prefer different artist AND different genre if possible
      const idealIdx = remaining.findIndex(
        (t) => t.artist.toLowerCase() !== last.artist.toLowerCase() && t.genre !== last.genre
      );
      if (idealIdx !== -1) {
        pickIdx = idealIdx;
      } else {
        const diffArtistIdx = remaining.findIndex(
          (t) => t.artist.toLowerCase() !== last.artist.toLowerCase()
        );
        if (diffArtistIdx !== -1) pickIdx = diffArtistIdx;
      }
    }

    ordered.push(remaining.splice(pickIdx, 1)[0]);
  }

  return ordered;
}

/**
 * Generate a complete, proportionally-targeted playlist with verified 30s audio previews.
 */
export async function generateTargetedPlaylist(
  players: Player[],
  totalRounds: number,
  onProgress?: (current: number, total: number, message: string) => void
): Promise<{ tracks: Track[]; breakdown: TasteBucketSummary[] }> {
  const breakdown = computeTasteBreakdown(players, totalRounds);
  const usedKeys = new Set<string>();
  const usedArtistsCount = new Map<string, number>();
  const tracks: Track[] = [];

  const registerTrack = (artist: string, title: string, seed?: CatalogSeed) => {
    usedKeys.add(makeTrackKey(artist, title));
    if (seed) {
      usedKeys.add(makeTrackKey(seed.artist, seed.title));
    }
    const aKey = artist.toLowerCase();
    usedArtistsCount.set(aKey, (usedArtistsCount.get(aKey) || 0) + 1);
  };

  // Step 1: Reserve up to 1 track per player who explicitly listed favorite artist(s)
  // (capped at 35% of total rounds so genre/decade balance stays dominant)
  const playersWithFavs = shuffle(players.filter((p) => p.favoriteArtists.length > 0));
  const maxFavTracks = Math.min(playersWithFavs.length, Math.max(1, Math.floor(totalRounds * 0.35)));
  const favBonusPlayers = playersWithFavs.slice(0, maxFavTracks);

  // Track which buckets we slightly trim when inserting a player's favorite artist
  const bucketQuotas = breakdown.map((b) => ({ ...b, remaining: b.plannedTracks }));

  for (const player of favBonusPlayers) {
    if (tracks.length >= totalRounds) break;
    const favArtist = shuffle(player.favoriteArtists)[0];
    onProgress?.(tracks.length, totalRounds, `Recherche d’une pépite de ${favArtist}...`);
    const found = await searchArtistTopTracks(favArtist, 6);
    const weightedFound = weightedShuffle(found, (f) =>
      appearanceStore.getWeight(f.artist, f.title)
    );
    const candidate = weightedFound.find(
      (f) => !usedKeys.has(makeTrackKey(f.artist, f.title))
    );

    if (candidate) {
      const decade = yearToDecade(candidate.year);
      const genre = player.genres[0] || 'pop_intl';
      tracks.push({
        id: crypto.randomUUID(),
        title: candidate.title,
        artist: candidate.artist,
        album: candidate.album,
        year: candidate.year,
        decade,
        genre,
        previewUrl: candidate.previewUrl,
        artworkUrl: candidate.artworkUrl,
        source: candidate.source,
        targetReason: `Artiste coup de cœur (${player.name})`,
        targetPlayerNames: [player.name],
        previousPlays: appearanceStore.getTrackPlayCount(candidate.artist, candidate.title),
        appearanceRate: appearanceStore.getAppearanceRatePercent(candidate.artist, candidate.title),
      });
      registerTrack(candidate.artist, candidate.title);

      // Decrement one slot from one of this player's buckets to preserve totalRounds
      const matchingBucket = bucketQuotas.find(
        (b) => b.remaining > 0 && b.playerNames.includes(player.name)
      );
      if (matchingBucket) {
        matchingBucket.remaining -= 1;
      } else {
        const largest = bucketQuotas.find((b) => b.remaining > 0);
        if (largest) largest.remaining -= 1;
      }
    }
  }

  // Step 2: Fill each proportional (genre, decade) bucket
  for (const bucket of bucketQuotas) {
    if (bucket.remaining <= 0) continue;

    const candidates = getCandidateSeedsForBucket(bucket.genre, bucket.decade, usedKeys);
    let filled = 0;

    for (const seed of candidates) {
      if (filled >= bucket.remaining || tracks.length >= totalRounds) break;

      // Avoid repeating the same artist more than twice in the same game
      if ((usedArtistsCount.get(seed.artist.toLowerCase()) || 0) >= 2) continue;

      const reason = formatBucketReason(bucket.genre, bucket.decade);
      onProgress?.(tracks.length, totalRounds, `Sélection : ${reason}...`);

      const resolved = await resolveTrackPreview(seed.artist, seed.title, seed.year);
      if (!resolved) continue;

      const key = makeTrackKey(resolved.artist, resolved.title);
      if (usedKeys.has(key)) continue;

      const prevPlays = Math.max(
        appearanceStore.getTrackPlayCount(seed.artist, seed.title),
        appearanceStore.getTrackPlayCount(resolved.artist, resolved.title)
      );
      const rate = Math.min(
        appearanceStore.getAppearanceRatePercent(seed.artist, seed.title),
        appearanceStore.getAppearanceRatePercent(resolved.artist, resolved.title)
      );

      tracks.push({
        id: crypto.randomUUID(),
        title: resolved.title,
        artist: resolved.artist,
        album: resolved.album,
        year: resolved.year || seed.year,
        decade: seed.decade,
        genre: seed.genre,
        previewUrl: resolved.previewUrl,
        artworkUrl: resolved.artworkUrl,
        source: resolved.source,
        targetReason: reason,
        targetPlayerNames: bucket.playerNames,
        previousPlays: prevPlays,
        appearanceRate: rate,
      });
      registerTrack(resolved.artist, resolved.title, seed);
      filled += 1;
    }
  }

  // Step 3: Safety backfill if any API lookups failed and we have fewer tracks than requested
  if (tracks.length < totalRounds) {
    const fallbackSeeds = weightedShuffle(MUSIC_CATALOG, (s) =>
      appearanceStore.getWeight(s.artist, s.title)
    );
    for (const seed of fallbackSeeds) {
      if (tracks.length >= totalRounds) break;
      const seedKey = makeTrackKey(seed.artist, seed.title);
      if (usedKeys.has(seedKey)) continue;
      if ((usedArtistsCount.get(seed.artist.toLowerCase()) || 0) >= 2) continue;

      onProgress?.(tracks.length, totalRounds, `Complément de la playlist...`);
      const resolved = await resolveTrackPreview(seed.artist, seed.title, seed.year);
      if (!resolved) continue;
      if (usedKeys.has(makeTrackKey(resolved.artist, resolved.title))) continue;

      tracks.push({
        id: crypto.randomUUID(),
        title: resolved.title,
        artist: resolved.artist,
        album: resolved.album,
        year: resolved.year || seed.year,
        decade: seed.decade,
        genre: seed.genre,
        previewUrl: resolved.previewUrl,
        artworkUrl: resolved.artworkUrl,
        source: resolved.source,
        targetReason: formatBucketReason(seed.genre, seed.decade),
        previousPlays: appearanceStore.getTrackPlayCount(seed.artist, seed.title),
        appearanceRate: appearanceStore.getAppearanceRatePercent(seed.artist, seed.title),
      });
      registerTrack(resolved.artist, resolved.title, seed);
    }
  }

  onProgress?.(tracks.length, totalRounds, 'Playlist prête !');
  return {
    tracks: smartShuffleTracks(tracks),
    breakdown,
  };
}
