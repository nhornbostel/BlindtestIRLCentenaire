import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Crown, Flame, Trophy } from 'lucide-react';
import type { Player } from '@shared/types';

interface ScoreboardProps {
  players: Player[];
  artistWinnerId?: string | null;
  titleWinnerId?: string | null;
  highlightPlayerId?: string | null;
  compact?: boolean;
}

export const Scoreboard: React.FC<ScoreboardProps> = ({
  players,
  artistWinnerId,
  titleWinnerId,
  highlightPlayerId,
  compact = false,
}) => {
  const sorted = [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.stats.bothHits - a.stats.bothHits;
  });

  const topScore = sorted[0]?.score ?? 0;

  return (
    <div className="jukebox-card rounded-3xl p-4 sm:p-5 flex flex-col h-full">
      <div className="flex items-center justify-between pb-3 mb-3 border-b border-brass-400/20">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-brass-500/20 border border-brass-400/40 flex items-center justify-center">
            <Trophy className="w-5 h-5 text-brass-300" />
          </div>
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-cream-50 leading-tight">
              Tableau des Scores
            </h2>
            <p className="text-xs text-cream-300/70">
              {players.length} {players.length > 1 ? 'participants' : 'participant'}
            </p>
          </div>
        </div>
        <span className="font-mono text-[11px] uppercase tracking-widest px-2.5 py-1 rounded-full bg-vinyl-950/70 border border-brass-400/20 text-brass-300">
          LIVE
        </span>
      </div>

      {sorted.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-cream-300/50">
          <span className="text-3xl mb-2">💿</span>
          <p className="text-sm">En attente des joueurs...</p>
        </div>
      ) : (
        <div className="space-y-2.5 overflow-y-auto pr-1 flex-1">
          <AnimatePresence>
            {sorted.map((player, idx) => {
              const isLeader = topScore > 0 && player.score === topScore;
              const isHighlighted = highlightPlayerId === player.id;
              const gotArtist = artistWinnerId === player.id;
              const gotTitle = titleWinnerId === player.id;

              return (
                <motion.div
                  key={player.id}
                  layout
                  initial={{ opacity: 0, x: 24 }}
                  animate={{
                    opacity: 1,
                    x: 0,
                    scale: isHighlighted ? 1.03 : 1,
                  }}
                  exit={{ opacity: 0, x: -24 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                  className={`relative rounded-2xl border transition-all ${
                    compact ? 'px-3 py-2.5' : 'px-3.5 py-3'
                  } ${
                    isHighlighted
                      ? 'bg-vinyl-800/95 shadow-[0_0_28px_rgba(240,190,82,0.35)]'
                      : 'bg-vinyl-900/75 hover:bg-vinyl-800/80'
                  }`}
                  style={{
                    borderColor: isHighlighted
                      ? player.color
                      : isLeader
                        ? 'rgba(240, 190, 82, 0.45)'
                        : 'rgba(240, 190, 82, 0.14)',
                  }}
                >
                  <div className="flex items-center gap-3">
                    {/* Rank Badge */}
                    <div
                      className={`w-7 h-7 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center shrink-0 ${
                        idx === 0 && topScore > 0
                          ? 'bg-brass-400 text-vinyl-950 shadow-[0_0_12px_rgba(240,190,82,0.5)]'
                          : idx === 1 && player.score > 0
                            ? 'bg-cream-200 text-vinyl-950'
                            : idx === 2 && player.score > 0
                              ? 'bg-amber-700 text-cream-50'
                              : 'bg-vinyl-950/80 text-cream-300/60'
                      }`}
                    >
                      {idx === 0 && topScore > 0 ? <Crown className="w-4 h-4" /> : `#${idx + 1}`}
                    </div>

                    {/* Player Vinyl Disc Avatar */}
                    <div
                      className="w-10 h-10 rounded-full flex items-center justify-center text-lg shrink-0 shadow-md border-2 border-vinyl-950"
                      style={{
                        background: `radial-gradient(circle at 35% 35%, ${player.color}, #16100c 145%)`,
                      }}
                    >
                      <span className="drop-shadow">{player.avatar}</span>
                    </div>

                    {/* Name & Round Tags */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-cream-50 truncate text-base">
                          {player.name}
                        </span>
                        {player.stats.streak >= 2 && (
                          <span
                            title={`Série de ${player.stats.streak} !`}
                            className="inline-flex items-center gap-0.5 text-[11px] font-mono font-bold text-jukebox-coral bg-jukebox-coral/15 px-1.5 py-0.5 rounded-full shrink-0"
                          >
                            <Flame className="w-3 h-3" />
                            {player.stats.streak}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span className="text-[11px] text-cream-300/60">
                          {player.kind === 'team' ? 'Équipe' : `${player.age} ans`}
                        </span>
                        {gotArtist && (
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-brass-400/25 text-brass-300 border border-brass-400/40">
                            🎤 Artiste
                          </span>
                        )}
                        {gotTitle && (
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-jukebox-coral/25 text-jukebox-coral border border-jukebox-coral/40">
                            🎵 Titre
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Flip-style Score Counter */}
                    <motion.div
                      key={player.score}
                      initial={{ scale: 1.45, color: player.color }}
                      animate={{ scale: 1, color: '#fdf9f2' }}
                      transition={{ type: 'spring', stiffness: 360, damping: 18 }}
                      className="font-mono text-2xl sm:text-3xl font-extrabold tabular-nums px-2.5 py-1 rounded-xl bg-vinyl-950/90 border border-brass-400/25 min-w-[3.25rem] text-center shadow-inner"
                    >
                      {player.score}
                    </motion.div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};
