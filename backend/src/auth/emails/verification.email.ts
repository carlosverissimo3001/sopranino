import { EmailMessage } from '../../email/types';
import { renderEmail } from './layout';

/**
 * Only the inbox itself is told that the address is contested. The sign-up
 * form says nothing, because anybody can type an address into it.
 */
const CONTESTED =
  'More than one account is using this address. Open the link in a browser where you are signed in to the one you want to keep: the others lose the address and their password.';

export function verificationEmail(
  to: string,
  link: string,
  contested: boolean,
): EmailMessage {
  return {
    to,
    subject: 'Confirm your email for sopranino',
    text: [
      'Confirm your address to finish setting up your sopranino account:',
      '',
      link,
      '',
      ...(contested ? [CONTESTED, ''] : []),
      'The link works once and expires in 24 hours.',
      'If you did not sign up, you can ignore this - nothing was created for you.',
    ].join('\n'),
    html: renderEmail({
      heading: 'Confirm your email',
      paragraphs: [
        'One click and this address is yours on sopranino, which is what lets you get back in if you ever forget your password.',
        ...(contested ? [CONTESTED] : []),
      ],
      action: { label: 'Confirm my email', href: link },
      footnote:
        'The link works once and expires in 24 hours. If you did not sign up, ignore this &mdash; nothing was created for you.',
    }),
  };
}
