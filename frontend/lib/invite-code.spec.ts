import { inviteCodeFrom } from './invite-code';

describe('inviteCodeFrom', () => {
  it('takes a typed code however it was typed', () => {
    expect(inviteCodeFrom(' abcd-2345 ')).toBe('ABCD2345');
  });

  it('takes the code out of a pasted invite link', () => {
    expect(
      inviteCodeFrom('https://sopranino.app/multiplayer/join/abcd2345?x=1'),
    ).toBe('ABCD2345');
  });

  it('is empty for nothing', () => {
    expect(inviteCodeFrom('   ')).toBe('');
  });
});
