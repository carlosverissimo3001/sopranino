import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { AuthTokenType } from '@prisma/client';
import { EmailService } from '../../email/services/email.service';
import { AuthTokenRepository } from '../repositories/auth-token.repository';
import { UserRepository } from '../repositories/user.repository';
import { EmailClaimService } from './email-claim.service';
import { EmailSendLimiter } from './email-send-limiter.service';
import { EmailVerificationService } from './email-verification.service';
import { hashAuthToken } from '../utils/auth-token';

const mockTokenRepository = { issue: jest.fn(), findByHash: jest.fn() };
const mockUserRepository = { findEmailClaimants: jest.fn() };
const mockClaims = { spend: jest.fn() };
const mockEmailService = { send: jest.fn() };
const mockLimiter = { claim: jest.fn() };

async function build() {
  const module = await Test.createTestingModule({
    providers: [
      EmailVerificationService,
      { provide: AuthTokenRepository, useValue: mockTokenRepository },
      { provide: UserRepository, useValue: mockUserRepository },
      { provide: EmailService, useValue: mockEmailService },
      { provide: EmailSendLimiter, useValue: mockLimiter },
      { provide: EmailClaimService, useValue: mockClaims },
      {
        provide: ConfigService,
        useValue: { get: () => 'https://unpaused.test' },
      },
    ],
  }).compile();

  return module.get(EmailVerificationService);
}

describe('EmailVerificationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLimiter.claim.mockResolvedValue(true);
    mockEmailService.send.mockResolvedValue(true);
    mockUserRepository.findEmailClaimants.mockResolvedValue(['user-1']);
  });

  describe('send', () => {
    it('mails a link, and stores only the hash of what it mailed', async () => {
      const service = await build();
      await service.send('user-1', 'player@example.com');

      const [{ tokenHash }] = mockTokenRepository.issue.mock.calls[0];
      const [message] = mockEmailService.send.mock.calls[0];

      const token = /token=([^\s"<]+)/.exec(message.text)?.[1];
      expect(token).toBeTruthy();
      expect(tokenHash).toBe(hashAuthToken(token!));
      expect(tokenHash).not.toBe(token);
      expect(message.to).toBe('player@example.com');
    });

    it('sends nothing when the address has been mailed too recently', async () => {
      mockLimiter.claim.mockResolvedValue(false);
      const service = await build();

      await service.send('user-1', 'player@example.com');

      expect(mockTokenRepository.issue).not.toHaveBeenCalled();
      expect(mockEmailService.send).not.toHaveBeenCalled();
    });

    it('says in the mail alone that other accounts are on the address', async () => {
      const service = await build();
      await service.send('user-1', 'player@example.com');
      mockUserRepository.findEmailClaimants.mockResolvedValue(['a', 'user-1']);
      await service.send('user-1', 'player@example.com');

      const [[alone], [contested]] = mockEmailService.send.mock.calls;
      expect(alone.text).not.toContain('More than one account');
      expect(contested.text).toContain('More than one account');
    });

    it('records the address the link was sent to, not just the user', async () => {
      const service = await build();
      await service.send('user-1', 'player@example.com');

      expect(mockTokenRepository.issue).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          email: 'player@example.com',
          type: AuthTokenType.EMAIL_VERIFICATION,
        }),
      );
    });
  });

  describe('confirm', () => {
    it('looks the token up by its hash, never by the token', async () => {
      const service = await build();
      const record = { id: 'token-row' };
      mockTokenRepository.findByHash.mockResolvedValue(record);
      mockClaims.spend.mockResolvedValue('done');

      await expect(service.confirm('a-token', 'session')).resolves.toBe('done');

      expect(mockTokenRepository.findByHash).toHaveBeenCalledWith(
        hashAuthToken('a-token'),
        AuthTokenType.EMAIL_VERIFICATION,
      );
      expect(mockClaims.spend).toHaveBeenCalledWith(record, 'session');
    });

    it('refuses a token nobody issued', async () => {
      mockTokenRepository.findByHash.mockResolvedValue(null);
      const service = await build();

      await expect(service.confirm('made-up')).resolves.toBe('dead');
      expect(mockClaims.spend).not.toHaveBeenCalled();
    });
  });
});
