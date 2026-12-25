import { Injectable } from '@nestjs/common';
import { AuthToken, AuthTokenType } from '@prisma/client';
import { AppLoggerService } from '../../logger/logger.service';
import { AuthTokenRepository } from '../repositories/auth-token.repository';
import { UserRepository } from '../repositories/user.repository';
import { SessionService } from './session.service';

/**
 * What came of opening a link. `dead` covers wrong, expired and already used
 * alike. `sign-in-first` leaves the link good: see `spend`.
 */
export type EmailLinkOutcome = 'done' | 'dead' | 'sign-in-first';

/**
 * Settles who an address belongs to. Anyone can type an address at sign-up, so
 * until one is proved it is only claimed, and several accounts may claim the
 * same one. The first to prove it takes it, and the rest let go of it.
 */
@Injectable()
export class EmailClaimService {
  private readonly logger: AppLoggerService;

  constructor(
    private readonly userRepository: UserRepository,
    private readonly tokenRepository: AuthTokenRepository,
    private readonly sessionService: SessionService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(EmailClaimService.name);
  }

  /**
   * Spends a link that was mailed to an address. Opening it proves the inbox,
   * but not which account the reader meant: somebody else may have claimed the
   * same address and had their own link sent there.
   *
   * So it goes to the claimant this browser is signed in to, whichever of them
   * asked for the mail. That also means a stranger who uses up the address's
   * daily mails has only filled its inbox with links its owner can use. With
   * nobody signed in it goes to the account that asked, but only while no
   * other is waiting: past that, a click would be a guess, and a wrong one
   * hands the address to the stranger.
   */
  async spend(
    record: AuthToken,
    currentSessionId?: string,
  ): Promise<EmailLinkOutcome> {
    if (record.expiresAt.getTime() < Date.now()) {
      // Used up, not retryable.
      await this.tokenRepository.tryConsume(record.id);
      return 'dead';
    }

    const holder = await this.userRepository.findByEmail(record.email);
    if (holder?.emailVerifiedAt) {
      await this.tokenRepository.tryConsume(record.id);
      return holder.id === record.userId ? 'done' : 'dead';
    }

    const claimants = await this.userRepository.findEmailClaimants(
      record.email,
    );
    const currentUserId = await this.currentUserId(currentSessionId);
    const isCurrent = !!currentUserId && claimants.includes(currentUserId);

    // An account that has since moved off the address proves nothing by it.
    if (!isCurrent && !claimants.includes(record.userId)) {
      await this.tokenRepository.tryConsume(record.id);
      return 'dead';
    }
    if (!isCurrent && claimants.length > 1) {
      return 'sign-in-first';
    }

    if (!(await this.tokenRepository.tryConsume(record.id))) return 'dead';
    return this.settle(isCurrent ? currentUserId : record.userId, record.email);
  }

  private async settle(
    userId: string,
    email: string,
  ): Promise<EmailLinkOutcome> {
    const before = await this.userRepository.findById(userId);
    const displaced = await this.userRepository.markEmailVerified(
      userId,
      email,
    );
    if (displaced === null) return 'dead';
    await this.signOut(displaced);

    // Links sent for the old address would act on one that is no longer the
    // account's. Verification links stay: `spend` already refuses them for
    // this account, and whoever really reads the old address may need them.
    if (before?.email !== email) {
      await this.tokenRepository.retire(userId, [
        AuthTokenType.PASSWORD_RESET,
        AuthTokenType.EMAIL_CHANGE,
        AuthTokenType.EMAIL_CHANGE_CANCEL,
      ]);
    }

    this.logger.log(`Verified an address for user ${userId}`);
    return 'done';
  }

  /** For an address proved without a link, by an OAuth provider's word. */
  async releaseOthers(userId: string, email: string): Promise<void> {
    await this.signOut(
      await this.userRepository.releaseOtherClaims(userId, email),
    );
  }

  /**
   * Whoever lost the address is still signed in as somebody who had it. They
   * keep what they played, as the guest their browser started out as.
   */
  private async signOut(userIds: string[]): Promise<void> {
    for (const userId of userIds) {
      await this.sessionService.deleteSessionsForUser(userId);
    }
  }

  /** A stale cookie only means nobody is signed in here. */
  private async currentUserId(sessionId?: string): Promise<string | undefined> {
    if (!sessionId) return undefined;
    try {
      return (await this.sessionService.getSession(sessionId)).userId;
    } catch {
      return undefined;
    }
  }
}
