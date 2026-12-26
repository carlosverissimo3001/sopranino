export type ShareOutcome = 'shared' | 'copied' | 'dismissed' | 'failed';

/**
 * Desktop Chrome implements `navigator.share` and answers it with an OS sheet
 * offering Teams and Outlook — more steps than a copy, to reach a worse set of
 * targets. The sheet only earns its place on a touch device, where the
 * alternative is copy, leave, find the app, paste.
 */
function prefersShareSheet(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

/** Whether sharing opens the native sheet here, for a button to say so. */
export function sharesNatively(): boolean {
  return (
    typeof navigator !== 'undefined' && !!navigator.share && prefersShareSheet()
  );
}

/**
 * Hands the result to the native share sheet on a touch device, and to the
 * clipboard everywhere else.
 *
 * Everything goes in `text` and nothing in `url`: several targets keep the url
 * and drop the text, which would send the link without the grid — the grid is
 * the part worth sending.
 */
export async function shareResult(text: string): Promise<ShareOutcome> {
  if (sharesNatively()) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (err) {
      // A cancelled sheet is a decision, not a failure — don't fall through
      // and put it on their clipboard behind their back.
      if ((err as { name?: string } | null)?.name === 'AbortError') {
        return 'dismissed';
      }
    }
  }

  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return 'failed';
  }

  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/**
 * Hands an image to the native share sheet on a touch device, and downloads it
 * everywhere else.
 */
export async function shareImage(
  image: Blob,
  fileName: string,
): Promise<'shared' | 'saved' | 'dismissed'> {
  const file = new File([image], fileName, { type: image.type });

  if (navigator.canShare?.({ files: [file] }) && prefersShareSheet()) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if ((err as { name?: string } | null)?.name === 'AbortError') {
        return 'dismissed';
      }
    }
  }

  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Not straight away: Safari reads the url after the click has returned.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'saved';
}
