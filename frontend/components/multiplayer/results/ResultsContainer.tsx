'use client';

import Link from 'next/link';
import { Home } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { useMe } from '@/hooks/auth/useMe';
import { useMultiplayerScoreboard } from '@/hooks/multiplayer/useMultiplayerScoreboard';
import { useMultiplayerSocket } from '@/hooks/multiplayer/useMultiplayerSocket';
import { ChatDock } from '@/components/multiplayer/ChatDock';
import { CHAT_ENABLED } from '@/lib/chat-socket';
import { useRoom } from '@/hooks/multiplayer/useRoom';
import { RoundBreakdown } from './RoundBreakdown';
import { ResultsHeader } from './ResultsHeader';
import { StandingsList } from './StandingsList';
import { WaitingForPlayers } from './WaitingForPlayers';
import { assignRanks, BG_GRADIENTS, deriveOutcome } from './results-utils';

interface ResultsContainerProps {
  roomId: string;
}

export function ResultsContainer({ roomId }: ResultsContainerProps) {
  const [socketPlayerProgress, setSocketPlayerProgress] = useState<
    Map<string, number>
  >(() => new Map());

  const onPlayerRoundComplete = useCallback(
    (data: { userId: string; roundIndex: number }) => {
      setSocketPlayerProgress((prev) => {
        const current = prev.get(data.userId) ?? -1;
        if (data.roundIndex <= current) return prev;
        const next = new Map(prev);
        next.set(data.userId, data.roundIndex);
        return next;
      });
    },
    [],
  );

  const {
    connected,
    onlineUserIds,
    hostDisconnected,
    messages,
    chatRefused,
    chatMuted,
    sendMessage,
  } = useMultiplayerSocket(roomId, {
    onPlayerRoundComplete,
  });
  const {
    data: scoreboard,
    isLoading,
    error,
  } = useMultiplayerScoreboard(roomId, connected);
  const { data: me } = useMe();
  const { data: room } = useRoom(roomId, connected);

  const scoreboardPlayerProgress = useMemo(() => {
    const progress = new Map<string, number>();
    if (!scoreboard) {
      return progress;
    }

    for (const round of scoreboard.rounds) {
      for (const player of round.players) {
        const current = progress.get(player.userId) ?? -1;
        if (round.roundIndex > current) {
          progress.set(player.userId, round.roundIndex);
        }
      }
    }

    return progress;
  }, [scoreboard]);

  const playerProgress = useMemo(() => {
    if (socketPlayerProgress.size === 0) {
      return scoreboardPlayerProgress;
    }

    const merged = new Map(scoreboardPlayerProgress);
    for (const [userId, roundIndex] of socketPlayerProgress) {
      const current = merged.get(userId) ?? -1;
      if (roundIndex > current) {
        merged.set(userId, roundIndex);
      }
    }
    return merged;
  }, [scoreboardPlayerProgress, socketPlayerProgress]);

  const isComplete = scoreboard?.isComplete ?? false;

  const currentUserId = useMemo(() => {
    if (!me || !room) {
      return undefined;
    }

    return room.players.find((player) => player.userId === me.userId)?.userId;
  }, [me, room]);

  const standings = useMemo(
    () => scoreboard?.standings ?? [],
    [scoreboard?.standings],
  );

  const ranks = useMemo(() => assignRanks(standings), [standings]);

  const { outcome, winners } = useMemo(
    () => deriveOutcome(standings, currentUserId),
    [standings, currentUserId],
  );

  const personalScore = useMemo(
    () =>
      standings.find((player) => player.userId === currentUserId)?.totalScore,
    [standings, currentUserId],
  );

  if (isLoading) {
    return (
      <div
        className="flex h-screen h-[100dvh] items-center justify-center"
        style={{ background: 'rgb(var(--bg))' }}
      >
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (error || !scoreboard) {
    return (
      <div
        className="flex h-screen h-[100dvh] items-center justify-center p-4"
        style={{ background: 'rgb(var(--bg))' }}
      >
        <div className="max-w-md text-center">
          <p className="mb-4 text-red-400">Failed to load results</p>
          <Link href="/" className="text-sm text-spotify-green hover:underline">
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  // With chat off, only the host keeps a dock, to turn it back on.
  const chat =
    CHAT_ENABLED &&
    (room?.chatEnabled !== false || currentUserId === room?.hostId) ? (
      <ChatDock
        messages={messages}
        players={room?.players}
        chatEnabled={room?.chatEnabled ?? true}
        isHost={currentUserId === room?.hostId}
        currentUserId={currentUserId}
        onSend={sendMessage}
        refused={chatRefused}
        muted={chatMuted}
        scope="results"
        channel={roomId}
        defaultOpen
      />
    ) : null;

  if (!isComplete) {
    return (
      <>
        <WaitingForPlayers
          players={room?.players ?? []}
          totalRounds={room?.roundCount ?? 0}
          playerProgress={playerProgress}
          onlineUserIds={onlineUserIds}
          currentUserId={currentUserId}
          hostDisconnected={hostDisconnected}
          finishDeadline={room?.finishDeadline}
          roomId={roomId}
          hostUserId={
            currentUserId && currentUserId === room?.hostId
              ? currentUserId
              : undefined
          }
        />
        {chat}
      </>
    );
  }

  if (standings.length === 0) {
    return null;
  }

  return (
    <div
      className="min-h-screen min-h-[100dvh] overflow-y-auto"
      style={{ background: 'rgb(var(--bg))' }}
    >
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{ background: BG_GRADIENTS[outcome] }}
      />

      <div className="sticky top-0 z-20 pt-[env(safe-area-inset-top)] border-b border-fg/5 bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl items-center px-3 py-3 sm:px-6">
          <Link
            href="/"
            aria-label="Back to Home"
            className="group flex items-center gap-2 text-sm font-bold text-fg/60 hover:text-fg transition-colors"
          >
            <Home className="h-4 w-4" />
            Back to Home
          </Link>
        </div>
      </div>

      <div className="relative z-10 flex flex-col p-3 sm:p-6 md:p-8 lg:p-10">
        <div className="mx-auto w-full max-w-5xl">
          <div className="mx-auto w-full max-w-xl">
            <ResultsHeader
              outcome={outcome}
              winners={winners}
              onlyLeaversScored={standings.some(
                (player) => player.leftEarly && player.totalScore > 0,
              )}
              personalScore={personalScore}
            />
            {room?.endedByHost && (
              <p className="-mt-3 mb-6 text-center text-xs text-fg/40">
                The host ended the game before everyone had finished
              </p>
            )}
          </div>

          {/* Each section spans the width and splits internally. Side by side
              left a tall standings column scrolling past an empty one, because
              a room has twenty players and only ever a handful of rounds. */}
          <StandingsList
            standings={standings}
            ranks={ranks}
            currentUserId={currentUserId}
          />

          <RoundBreakdown rounds={scoreboard.rounds} />
        </div>
      </div>

      {chat}
    </div>
  );
}
