import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthTokenType } from '@prisma/client';
import { EmailService } from '../../email/services/email.service';
import { AuthTokenRepository } from '../repositories/auth-token.repository';
import { UserRepository } from '../repositories/user.repository';
import { EMAIL_VERIFICATION_TTL_SECONDS } from '../consts';
import { createAuthToken, hashAuthToken } from '../utils/auth-token';
import { verificationEmail } from '../emails/verification.email';
import { EmailClaimService, EmailLinkOutcome } from './email-claim.service';
import { EmailSendLimiter } from './email-send-limiter.service';

@Injectable()
export class EmailVerificationService {
  private readonly frontendUrl: string;

  constructor(
    private readonly userRepository: UserRepository,
    private readonly tokenRepository: AuthTokenRepository,
    private readonly emailService: EmailService,
    private readonly limiter: EmailSendLimiter,
    private readonly claims: EmailClaimService,
    configService: ConfigService,
  ) {
    this.frontendUrl =
      configService.get<string>('FRONTEND_URL') || 'http://localhost:3000';
  }

  /**
   * Sends a fresh link, if the address is allowed one right now. Says nothing
   * about whether it sent: the caller must answer the same way for an address
   * with an account and one without.
   */
  async send(userId: string, email: string): Promise<void> {
    if (!(await this.limiter.claim(email, 'verify'))) {
      return;
    }

    const { token, tokenHash } = createAuthToken();
    await this.tokenRepository.issue({
      userId,
      email,
      type: AuthTokenType.EMAIL_VERIFICATION,
      tokenHash,
      expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_SECONDS * 1000),
    });

    const link = `${this.frontendUrl}/verify?token=${token}`;
    const claimants = await this.userRepository.findEmailClaimants(email);
    await this.emailService.send(
      verificationEmail(email, link, claimants.length > 1),
    );
  }

  /** Spends a link: see EmailClaimService for whose account it proves. */
  async confirm(
    token: string,
    currentSessionId?: string,
  ): Promise<EmailLinkOutcome> {
    const record = await this.tokenRepository.findByHash(
      hashAuthToken(token),
      AuthTokenType.EMAIL_VERIFICATION,
    );
    return record ? this.claims.spend(record, currentSessionId) : 'dead';
  }
}
