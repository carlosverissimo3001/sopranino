export const INVITE_CODE_LENGTH = 8;

/** Pasting the whole invite link should work as well as typing the code. */
export function inviteCodeFrom(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';

  const joinPathPattern = /(?:^|\/+)multiplayer\/join\/([^/?#\s]+)/i;
  const pathMatch = trimmed.match(joinPathPattern);
  const candidate = pathMatch?.[1] ?? trimmed;

  return candidate
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, INVITE_CODE_LENGTH);
}
