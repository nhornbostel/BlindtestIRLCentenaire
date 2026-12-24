import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { Crown, Flame, Sparkles, Trophy } from 'lucide-react';
import type { Player } from '@shared/types';

interface PodiumViewProps {
  players: Player[];
  eventTitle: string;
}

export const PodiumView: React.FC<PodiumViewProps> = ({ players, eventTitle }) => {
  const sorted = [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.stats.bothHits - a.stats.bothHits;
  });

  const top3 = sorted.slice(0, 3);
  const rest = sorted.slice(3);

  const bestStreakPlayer = [...players].sort((a, b) => b.stats.bestStreak - a.stats.bestStreak)[0];
  const bestDoublePlayer = [...players].sort((a, b) => b.stats.bothHits - a.stats.bothHits)[0];

  useEffect(() => {
    const end = Date.now() + 3500;
    const colors = ['#f0be52', '#ff5a36', '#38d9a9', '#fdf9f2'];
    const frame = () => {
      confetti({
        particleCount: 4,
        angle: 60,
        spread: 55,
        origin: { x: 0, y: 0.7 },
        colors,
      });
      confetti({
        particleCount: 4,
        angle: 120,
        spread: 55,
        origin: { x: 1, y: 0.7 },
        colors,
      });
      if (Date.now() < end) requestAnimationFrame(frame);
    };
    frame();
  }, []);

  // Visual podium order: 2nd, 1st, 3rd
  const podiumOrder = [
    top3[1] ? { player: top3[1], rank: 2, height: 'h-44', label: 'Vinyle d’Argent', ring: '#e2e8f0' } : null,
    top3[0] ? { player: top3[0], rank: 1, height: 'h-60', label: 'Vinyle d’Or', ring: '#f0be52' } : null,
    top3[2] ? { player: top3[2], rank: 3, height: 'h-32', label: 'Vinyle de Bronze', ring: '#d97706' } : null,
  ].filter(Boolean) as Array<{
    player: Player;
    rank: number;
    height: string;
    label: string;
    ring: string;
  }>;

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col items-center py-6 px-4">
      <motion.div
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-center mb-10"
      >
        <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-brass-500/20 border border-brass-400/40 text-brass-300 font-mono text-xs uppercase tracking-widest mb-3">
          <Trophy className="w-4 h-4" /> Palmarès Final
        </span>
        <h1 className="font-display text-4xl sm:text-6xl font-black brass-text">
          {eventTitle}
        </h1>
      </motion.div>

      {/* Podium Columns */}
      <div className="flex items-end justify-center gap-4 sm:gap-8 w-full max-w-3xl mb-10">
        {podiumOrder.map(({ player, rank, height, label, ring }, i) => (
          <motion.div
            key={player.id}
            initial={{ opacity: 0, y: 60 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: rank === 1 ? 0.35 : rank === 2 ? 0.15 : 0.0, type: 'spring', stiffness: 120 }}
            className="flex-1 flex flex-col items-center"
          >
            {rank === 1 && (
              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 2, repeat: Infinity }}
                className="mb-2"
              >
                <Crown className="w-10 h-10 text-brass-400 drop-shadow-[0_0_15px_rgba(240,190,82,0.8)]" />
              </motion.div>
            )}

            {/* Vinyl Disc Avatar */}
            <div
              className="w-20 h-20 sm:w-24 sm:h-24 rounded-full flex items-center justify-center text-4xl shadow-2xl border-4 mb-3"
              style={{
                borderColor: ring,
                background: `radial-gradient(circle at 30% 30%, ${player.color}, #16100c 145%)`,
                boxShadow: `0 0 32px ${ring}55`,
              }}
            >
              {player.avatar}
            </div>

            <p className="font-display text-xl sm:text-2xl font-bold text-cream-50 text-center truncate max-w-full">
              {player.name}
            </p>
            <p className="font-mono text-xs text-brass-300/80 mb-3">{label}</p>

            <div
              className={`w-full ${height} rounded-t-3xl jukebox-card flex flex-col items-center justify-start pt-5 border-b-0`}
              style={{ borderColor: `${ring}80` }}
            >
              <span className="font-mono text-3xl sm:text-5xl font-black text-cream-50">
                {player.score}
              </span>
              <span className="font-mono text-xs uppercase tracking-widest text-cream-300/70 mt-1">
                points
              </span>
              <span className="mt-auto pb-4 font-display text-2xl font-black opacity-30">
                #{rank}
              </span>
            </div>
          </motion.div>
        ))}
      </div>

      {/* Fun Party Awards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full max-w-2xl mb-8">
        {bestDoublePlayer && bestDoublePlayer.stats.bothHits > 0 && (
          <div className="jukebox-card rounded-2xl p-4 flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-brass-500/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-6 h-6 text-brass-300" />
            </div>
            <div>
              <p className="text-xs font-mono uppercase tracking-wider text-cream-300/70">
                Roi / Reine des Doublés
              </p>
              <p className="font-display text-lg font-bold text-cream-50">
                {bestDoublePlayer.avatar} {bestDoublePlayer.name}{' '}
                <span className="font-mono text-sm text-brass-300">
                  ({bestDoublePlayer.stats.bothHits} doublés)
                </span>
              </p>
            </div>
          </div>
        )}

        {bestStreakPlayer && bestStreakPlayer.stats.bestStreak > 1 && (
          <div className="jukebox-card rounded-2xl p-4 flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-jukebox-coral/20 flex items-center justify-center shrink-0">
              <Flame className="w-6 h-6 text-jukebox-coral" />
            </div>
            <div>
              <p className="text-xs font-mono uppercase tracking-wider text-cream-300/70">
                Meilleure Série de Feu
              </p>
              <p className="font-display text-lg font-bold text-cream-50">
                {bestStreakPlayer.avatar} {bestStreakPlayer.name}{' '}
                <span className="font-mono text-sm text-jukebox-coral">
                  ({bestStreakPlayer.stats.bestStreak} d’affilée)
                </span>
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Remaining participants */}
      {rest.length > 0 && (
        <div className="w-full max-w-2xl jukebox-card rounded-2xl p-4">
          <div className="space-y-2">
            {rest.map((p, i) => (
              <div
                key={p.id}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-vinyl-950/60"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm text-cream-300/60 w-7">#{i + 4}</span>
                  <span>{p.avatar}</span>
                  <span className="font-medium text-cream-100">{p.name}</span>
                </div>
                <span className="font-mono font-bold text-brass-300">{p.score} pts</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
