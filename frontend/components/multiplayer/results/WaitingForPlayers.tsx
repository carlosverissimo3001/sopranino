'use client';

import Image from 'next/image';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Loader2 } from 'lucide-react';

import type { RoomPlayerDto } from '@/sdk';
import { HostDisconnectedBanner } from '../HostDisconnectedBanner';
import { useStaysTrue } from '@/hooks/useStaysTrue';
import { useFinishCountdown } from '@/hooks/multiplayer/useFinishCountdown';
import { EndGameButton } from '../EndGameButton';

/** A refresh takes a player offline for a moment; past this they have gone. */
const LEFT_AFTER_MS = 5000;

interface PlayerProgressProps {
  player: RoomPlayerDto;
  completedRounds: number;
  totalRounds: number;
  isOnline: boolean;
  isCurrentUser: boolean;
}

function PlayerProgress({
  player,
  completedRounds,
  totalRounds,
  isOnline,
  isCurrentUser,
}: PlayerProgressProps) {
  const isDone = completedRounds >= totalRounds;
  const hasLeft = useStaysTrue(!isOnline, LEFT_AFTER_MS) && !isDone;

  return (
    <div className="flex items-center gap-3 bg-bg px-4 py-3.5">
      {/* Avatar */}
      <div className="relative shrink-0">
        {player.avatarUrl ? (
          <Image
            src={player.avatarUrl}
            alt={player.displayName}
            width={40}
            height={40}
            className="w-10 h-10 rounded-full object-cover border-2 border-fg/10"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-fg/10 border-2 border-fg/10 flex items-center justify-center text-sm font-bold text-fg/60">
            {player.displayName.charAt(0).toUpperCase()}
          </div>
        )}
        {/* Status indicator on avatar */}
        <div
          className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-bg flex items-center justify-center ${
            isDone ? 'bg-green-500' : 'bg-fg/20'
          }`}
        >
          {isDone ? (
            <Check className="w-2.5 h-2.5 text-fg" strokeWidth={3} />
          ) : (
            !hasLeft && (
              <div className="w-1.5 h-1.5 rounded-full bg-[#1DB954]/60" />
            )
          )}
        </div>
      </div>

      {/* Name + progress */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1.5">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span
              className={`truncate text-sm font-semibold ${
                hasLeft ? 'text-fg/45' : 'text-fg'
              }`}
            >
              {player.displayName}
            </span>
            {isCurrentUser && (
              <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-spotify-green">
                You
              </span>
            )}
          </span>
          <span
            className={`text-xs font-mono shrink-0 ml-2 ${
              isDone ? 'text-green-400 font-semibold' : 'text-fg/30'
            }`}
          >
            {isDone
              ? 'Done'
              : hasLeft
                ? 'Left'
                : `${completedRounds}/${totalRounds}`}
          </span>
        </div>
        <div className="flex gap-1">
          {Array.from({ length: totalRounds }, (_, i) => (
            <div
              key={i}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                i < completedRounds
                  ? isDone
                    ? 'bg-green-500'
                    : 'bg-[#1DB954]'
                  : 'bg-fg/10'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

interface WaitingForPlayersProps {
  players: RoomPlayerDto[];
  totalRounds: number;
  playerProgress: Map<string, number>;
  onlineUserIds: string[];
  currentUserId?: string;
  hostDisconnected: boolean;
  /** Set once somebody has played the room out: when the rest stop counting. */
  finishDeadline?: Date;
  roomId: string;
  /** The host's own id, when the viewer is the host: done, and able to stop waiting. */
  hostUserId?: string;
}

export function WaitingForPlayers({
  players,
  totalRounds,
  playerProgress,
  onlineUserIds,
  currentUserId,
  hostDisconnected,
  finishDeadline,
  roomId,
  hostUserId,
}: WaitingForPlayersProps) {
  const secondsLeft = useFinishCountdown(finishDeadline);
  // Empty until the socket has said who is here, which is not nobody.
  const isOnline = (userId: string) =>
    onlineUserIds.length === 0 || onlineUserIds.includes(userId);
  const stillPlaying = players.filter(
    (p) =>
      p.userId !== hostUserId &&
      isOnline(p.userId) &&
      (playerProgress.get(p.userId) ?? -1) + 1 < totalRounds,
  ).length;
  return (
    <div
      className="flex min-h-screen min-h-[100dvh] justify-center py-10"
      style={{ background: 'rgb(var(--bg))' }}
    >
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background: `radial-gradient(ellipse 120% 80% at 50% 0%, rgba(29, 185, 84, 0.1) 0%, transparent 50%),
             radial-gradient(ellipse 80% 120% at 80% 100%, rgba(29, 185, 84, 0.08) 0%, transparent 50%)`,
        }}
      />

      <div className="relative z-10 my-auto w-full max-w-2xl px-4">
        {/* Header */}
        <div className="text-center mb-8">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
            className="mb-4 inline-block"
          >
            <Loader2 className="h-8 w-8 text-spotify-green" />
          </motion.div>
          <h2 className="mb-2 text-xl font-bold text-fg">
            Waiting for other players
          </h2>
          {secondsLeft === null ? (
            <p className="text-sm text-fg/40">
              Results appear once everyone finishes, or soon after the host does
            </p>
          ) : (
            <p className="text-sm text-fg/40">
              {hostUserId
                ? 'Everyone else has'
                : 'The host has finished, so results appear within'}{' '}
              <span className="font-semibold tabular-nums text-fg">
                {secondsLeft}s
              </span>
              {hostUserId && ' to finish'}
            </p>
          )}
          {hostUserId && stillPlaying > 0 && (
            <div className="mt-4 flex justify-center">
              <EndGameButton roomId={roomId} stillPlaying={stillPlaying} />
            </div>
          )}
        </div>

        {/* Host disconnected warning */}
        <AnimatePresence>
          {hostDisconnected && <HostDisconnectedBanner />}
        </AnimatePresence>

        {/* Player progress card */}
        {players.length > 0 && totalRounds > 0 && (
          <div className="grid gap-px overflow-hidden rounded-2xl border border-fg/10 bg-fg/5 sm:grid-cols-2">
            {players.map((player) => (
              <PlayerProgress
                key={player.id}
                player={player}
                completedRounds={(playerProgress.get(player.userId) ?? -1) + 1}
                totalRounds={totalRounds}
                isOnline={isOnline(player.userId)}
                isCurrentUser={player.userId === currentUserId}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
