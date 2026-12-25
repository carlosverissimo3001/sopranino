import { Module } from '@nestjs/common';
import { AuthController } from './controllers/auth.controller';
import { AuthService } from './services/auth.service';
import { AccountMergeService } from './services/account-merge.service';
import { SpotifyService } from './services/spotify.service';
import { SpotifyAuthService } from './services/spotify-auth.service';
import { GoogleService } from './services/google.service';
import { GoogleAuthService } from './services/google-auth.service';
import { SessionService } from './services/session.service';
import { SpotifyUnlinkService } from './services/spotify-unlink.service';
import { UserRepository } from './repositories/user.repository';
import { ProvisioningSessionGuard } from '../utils/guards/provisioning-session.guard';
import { AuthTokenRepository } from './repositories/auth-token.repository';
import { EmailSendLimiter } from './services/email-send-limiter.service';
import { EmailClaimService } from './services/email-claim.service';
import { EmailVerificationService } from './services/email-verification.service';
import { PasswordResetService } from './services/password-reset.service';
import { EmailChangeService } from './services/email-change.service';
import { UserPreferencesStoreModule } from '../user-preferences/user-preferences-store.module';

@Module({
  controllers: [AuthController],
  imports: [UserPreferencesStoreModule],
  providers: [
    AuthService,
    AccountMergeService,
    SpotifyService,
    SpotifyAuthService,
    GoogleService,
    GoogleAuthService,
    SessionService,
    SpotifyUnlinkService,
    UserRepository,
    AuthTokenRepository,
    EmailSendLimiter,
    EmailClaimService,
    EmailVerificationService,
    PasswordResetService,
    EmailChangeService,
    ProvisioningSessionGuard,
  ],
  exports: [
    AuthService,
    AccountMergeService,
    SessionService,
    SpotifyAuthService,
    UserRepository,
    EmailVerificationService,
  ],
})
export class AuthModule {}
