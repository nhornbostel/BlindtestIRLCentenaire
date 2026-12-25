import React from 'react';
import { DECADES, GENRES, type TasteBucketSummary } from '@shared/types';

interface TasteBreakdownProps {
  buckets: TasteBucketSummary[];
  compact?: boolean;
  infiniteMode?: boolean;
}

export const TasteBreakdown: React.FC<TasteBreakdownProps> = ({
  buckets,
  compact = false,
  infiniteMode = false,
}) => {
  if (buckets.length === 0) return null;

  return (
    <div className="space-y-3">
      {/* Stacked proportional bar */}
      <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-vinyl-950 border border-brass-400/20">
        {buckets.map((b) => {
          const g = GENRES.find((x) => x.id === b.genre);
          return (
            <div
              key={`${b.genre}-${b.decade}`}
              style={{
                width: `${Math.max(2, b.percentage)}%`,
                backgroundColor: g?.color || '#f0be52',
              }}
              title={`${g?.shortLabel} (${b.decade}) : ${b.percentage}% (${b.plannedTracks} titres)`}
              className="h-full border-r border-vinyl-950/60 last:border-r-0 transition-all duration-500"
            />
          );
        })}
      </div>

      {/* Breakdown pills */}
      <div className={`grid gap-2 ${compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
        {buckets.slice(0, compact ? 6 : 9).map((b) => {
          const g = GENRES.find((x) => x.id === b.genre);
          const d = DECADES.find((x) => x.id === b.decade);
          return (
            <div
              key={`${b.genre}-${b.decade}`}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-vinyl-950/75 border border-brass-400/15 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: g?.color || '#f0be52' }}
                />
                <span className="truncate text-cream-100 font-medium">
                  {g?.emoji} {g?.shortLabel} •{' '}
                  <span className="text-cream-300">{g?.timeless ? 'Intemporel' : d?.label}</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 font-mono">
                <span className="text-brass-300 font-bold">{b.percentage}%</span>
                {!infiniteMode && <span className="text-cream-300/60">({b.plannedTracks})</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
