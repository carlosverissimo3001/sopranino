import { Test } from '@nestjs/testing';
import { AuthTokenType } from '@prisma/client';
import { AppLoggerService } from '../../logger/logger.service';
import { AuthTokenRepository } from '../repositories/auth-token.repository';
import { UserRepository } from '../repositories/user.repository';
import { EmailClaimService } from './email-claim.service';
import { SessionService } from './session.service';

const EMAIL = 'player@example.com';
const OWNER = 'owner';
const SQUATTER = 'squatter';

const mockTokenRepository = { tryConsume: jest.fn(), retire: jest.fn() };
const mockUserRepository = {
  findById: jest.fn(),
  findByEmail: jest.fn(),
  findEmailClaimants: jest.fn(),
  markEmailVerified: jest.fn(),
  releaseOtherClaims: jest.fn(),
};
const mockSessionService = {
  getSession: jest.fn(),
  deleteSessionsForUser: jest.fn(),
};

const linkFor = (userId: string, overrides = {}) => ({
  id: `link-of-${userId}`,
  userId,
  email: EMAIL,
  type: AuthTokenType.EMAIL_VERIFICATION,
  tokenHash: 'hash',
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + 60_000),
  ...overrides,
});

describe('EmailClaimService', () => {
  let service: EmailClaimService;

  beforeEach(async () => {
    jest.resetAllMocks();
    mockTokenRepository.tryConsume.mockResolvedValue(true);
    mockUserRepository.findByEmail.mockResolvedValue(null);
    mockUserRepository.findEmailClaimants.mockResolvedValue([OWNER]);
    mockUserRepository.findById.mockResolvedValue({ id: OWNER, email: EMAIL });
    mockUserRepository.markEmailVerified.mockResolvedValue([]);
    mockUserRepository.releaseOtherClaims.mockResolvedValue([]);
    mockSessionService.getSession.mockRejectedValue(new Error('no session'));

    const logger = new AppLoggerService();
    jest.spyOn(logger, 'log').mockImplementation(() => {});
    const module = await Test.createTestingModule({
      providers: [
        EmailClaimService,
        { provide: AuthTokenRepository, useValue: mockTokenRepository },
        { provide: UserRepository, useValue: mockUserRepository },
        { provide: SessionService, useValue: mockSessionService },
        { provide: AppLoggerService, useValue: logger },
      ],
    }).compile();
    service = module.get(EmailClaimService);
  });

  const signedInAs = (userId: string) =>
    mockSessionService.getSession.mockResolvedValue({ userId });

  it('refuses a link spent by a simultaneous request', async () => {
    mockTokenRepository.tryConsume.mockResolvedValue(false);
    await expect(service.spend(linkFor(OWNER))).resolves.toBe('dead');
    expect(mockUserRepository.markEmailVerified).not.toHaveBeenCalled();
  });

  it('leaves sessions alone if another claimant won while this link waited', async () => {
    mockUserRepository.markEmailVerified.mockResolvedValue(null);
    await expect(service.spend(linkFor(OWNER))).resolves.toBe('dead');
    expect(mockSessionService.deleteSessionsForUser).not.toHaveBeenCalled();
    expect(mockTokenRepository.retire).not.toHaveBeenCalled();
  });

  describe('with one account on the address', () => {
    it('verifies it from any browser, signed in or not', async () => {
      await expect(service.spend(linkFor(OWNER))).resolves.toBe('done');

      expect(mockTokenRepository.tryConsume).toHaveBeenCalledWith(
        'link-of-owner',
      );
      expect(mockUserRepository.markEmailVerified).toHaveBeenCalledWith(
        OWNER,
        EMAIL,
      );
    });

    it('spends an expired link and verifies nobody', async () => {
      const expired = linkFor(OWNER, { expiresAt: new Date(Date.now() - 1) });

      await expect(service.spend(expired)).resolves.toBe('dead');

      expect(mockTokenRepository.tryConsume).toHaveBeenCalled();
      expect(mockUserRepository.markEmailVerified).not.toHaveBeenCalled();
    });

    it('refuses a link whose account has moved off the address', async () => {
      mockUserRepository.findEmailClaimants.mockResolvedValue([]);

      await expect(service.spend(linkFor(OWNER))).resolves.toBe('dead');

      expect(mockUserRepository.markEmailVerified).not.toHaveBeenCalled();
    });
  });

  describe('with a squatter on the address too', () => {
    beforeEach(() => {
      mockUserRepository.findEmailClaimants.mockResolvedValue([
        SQUATTER,
        OWNER,
      ]);
      mockUserRepository.markEmailVerified.mockResolvedValue([SQUATTER]);
    });

    it('gives the address to the account this browser is signed in to', async () => {
      signedInAs(OWNER);

      await expect(service.spend(linkFor(OWNER), 'session')).resolves.toBe(
        'done',
      );

      expect(mockUserRepository.markEmailVerified).toHaveBeenCalledWith(
        OWNER,
        EMAIL,
      );
    });

    // The squatter can use up the mails for the day, but every one of them
    // lands in the owner's inbox.
    it('lets the owner use a link the squatter asked for', async () => {
      signedInAs(OWNER);

      await expect(service.spend(linkFor(SQUATTER), 'session')).resolves.toBe(
        'done',
      );

      expect(mockUserRepository.markEmailVerified).toHaveBeenCalledWith(
        OWNER,
        EMAIL,
      );
    });

    it('signs the squatter out, and nobody else', async () => {
      signedInAs(OWNER);

      await service.spend(linkFor(OWNER), 'session');

      expect(mockSessionService.deleteSessionsForUser.mock.calls).toEqual([
        [SQUATTER],
      ]);
    });

    it.each([
      ['nobody', undefined],
      ['an account with no claim to the address', 'passer-by'],
    ])(
      'does not guess in a browser signed in to %s, and keeps the link good',
      async (_who, userId) => {
        if (userId) signedInAs(userId);

        await expect(service.spend(linkFor(SQUATTER), 'session')).resolves.toBe(
          'sign-in-first',
        );

        expect(mockUserRepository.markEmailVerified).not.toHaveBeenCalled();
        expect(mockTokenRepository.tryConsume).not.toHaveBeenCalled();
      },
    );
  });

  describe('once the address is proved', () => {
    beforeEach(() => {
      mockUserRepository.findByEmail.mockResolvedValue({
        id: OWNER,
        email: EMAIL,
        emailVerifiedAt: new Date(),
      });
    });

    it('refuses a squatter who turns up late with a link', async () => {
      signedInAs(SQUATTER);

      await expect(service.spend(linkFor(SQUATTER), 'session')).resolves.toBe(
        'dead',
      );

      expect(mockUserRepository.markEmailVerified).not.toHaveBeenCalled();
    });

    it('is still a yes to the account that proved it', async () => {
      await expect(service.spend(linkFor(OWNER))).resolves.toBe('done');
    });
  });

  describe('when the address is a change from another one', () => {
    beforeEach(() => {
      mockUserRepository.findById.mockResolvedValue({
        id: OWNER,
        email: 'old@example.com',
      });
    });

    it('retires the links sent for the old address', async () => {
      await service.spend(linkFor(OWNER));

      expect(mockTokenRepository.retire).toHaveBeenCalledWith(
        OWNER,
        expect.arrayContaining([
          AuthTokenType.PASSWORD_RESET,
          AuthTokenType.EMAIL_CHANGE,
          AuthTokenType.EMAIL_CHANGE_CANCEL,
        ]),
      );
    });

    // A squatter who moves to an address of their own would otherwise take
    // the links in the owner's inbox with them, on a day with no mails left.
    it('leaves the verification links the old inbox holds', async () => {
      await service.spend(linkFor(OWNER));

      expect(mockTokenRepository.retire.mock.calls[0][1]).not.toContain(
        AuthTokenType.EMAIL_VERIFICATION,
      );
    });
  });

  it('signs out whoever loses an address an OAuth provider vouched for', async () => {
    mockUserRepository.releaseOtherClaims.mockResolvedValue([SQUATTER]);

    await service.releaseOthers(OWNER, EMAIL);

    expect(mockSessionService.deleteSessionsForUser.mock.calls).toEqual([
      [SQUATTER],
    ]);
  });
});
