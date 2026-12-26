'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useMe } from '@/hooks/auth/useMe';
import { useEnsureSession } from '@/hooks/auth/useEnsureSession';
import { useJoinRoom } from '@/hooks/multiplayer/useJoinRoom';
import { INVITE_CODE_LENGTH, inviteCodeFrom } from '@/lib/invite-code';

/** The way in for somebody who was read a code rather than sent a link. */
export function JoinWithCode() {
  const [code, setCode] = useState('');
  const router = useRouter();
  const { data: user } = useMe();
  const ensureSession = useEnsureSession();
  const joinRoom = useJoinRoom();
  const isPending = ensureSession.isPending || joinRoom.isPending;
  const failed = joinRoom.isError || ensureSession.isError;

  const join = () =>
    joinRoom.mutate(code, {
      onSuccess: (room) => router.push(`/multiplayer/${room.id}`),
    });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== INVITE_CODE_LENGTH || isPending) return;
    // Submitting is the deliberate act that mints an identity for a visitor
    // who has none, as tapping a room is.
    if (user) join();
    else ensureSession.mutate(undefined, { onSuccess: join });
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-sm">
      <label htmlFor="invite-code" className="text-sm font-bold">
        Have an invite code?
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="invite-code"
          type="text"
          value={code}
          onChange={(event) => {
            setCode(inviteCodeFrom(event.target.value));
            joinRoom.reset();
          }}
          placeholder="Code or link"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={failed}
          aria-describedby={failed ? 'invite-code-error' : undefined}
          className="h-12 w-full min-w-0 rounded-2xl border border-fg/15 bg-fg/5 px-4 font-mono font-bold tracking-widest text-fg transition-colors placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-fg/45 focus:border-spotify-green/50 focus:outline-none"
        />
        <button
          type="submit"
          disabled={code.length !== INVITE_CODE_LENGTH || isPending}
          className="flex h-12 w-20 shrink-0 items-center justify-center rounded-2xl bg-spotify-green text-sm font-black text-black transition-[background-color,opacity] hover:bg-spotify-green/90 disabled:opacity-40"
        >
          {isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-label="Joining" />
          ) : (
            'Join'
          )}
        </button>
      </div>
      {failed && (
        <p
          id="invite-code-error"
          role="alert"
          className="mt-2 text-sm font-bold text-red-400"
        >
          {joinRoom.error?.message ?? 'Could not get you in. Try again.'}
        </p>
      )}
    </form>
  );
}
