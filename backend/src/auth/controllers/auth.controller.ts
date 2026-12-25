import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Request, Response } from 'express';
import {
  DEVICE_COOKIE_NAME,
  OAUTH_STATE_COOKIE_NAME,
  OAUTH_STATE_TTL,
  SESSION_COOKIE_NAME,
} from '../../consts';
import { AuthMeResponseDto } from '../dto/auth.dto';
import { PatchUserDto } from '../dto/patch-user.dto';
import { SignupDto } from '../dto/signup.dto';
import { LoginDto } from '../dto/login.dto';
import { AuthService } from '../services/auth.service';
import { AppLoggerService } from '../../logger/logger.service';
import { SessionId } from '../../utils/decorators/sessionId.decorator';
import { ConfirmEmailDto } from '../dto/confirm-email.dto';
import { EmailVerificationResultDto } from '../dto/email-verification.dto';
import { EmailVerificationService } from '../services/email-verification.service';
import { PasswordResetService } from '../services/password-reset.service';
import { EmailChangeService } from '../services/email-change.service';
import {
  EmailChangeResultDto,
  RequestEmailChangeControllerDto,
} from '../dto/email-change.dto';
import {
  ChangePasswordDto,
  ConfirmPasswordResetDto,
  PasswordResetResultDto,
  RequestPasswordResetDto,
} from '../dto/password-reset.dto';
import { ProvisioningSessionGuard } from '../../utils/guards/provisioning-session.guard';
import { ThrottlerGuard, Throttle } from '@nestjs/throttler';
import {
  THROTTLE_START,
  THROTTLE_CREDENTIALS,
  THROTTLE_CREDENTIALS_LIMIT,
  THROTTLE_START_LIMIT,
  THROTTLE_TTL,
} from '@throttle/throttle.constants';
import { SpotifyOAuthCallbackDto } from '../dto/spotify/spotify-oauth-callback.dto';
import { GoogleOAuthCallbackDto } from '../dto/google-oauth-callback.dto';
import { GoogleAuthService } from '../services/google-auth.service';
import { SpotifyUnlinkService } from '../services/spotify-unlink.service';
import { SPOTIFY_RETURN_COOKIE } from '../consts';
import {
  AUTH_FAILED,
  buildErrorRedirect,
  callbackErrorCode,
  getClearCookieOptions,
  getCookieOptions,
} from '../utils/http-helpers';

@ApiTags('Api')
@Controller('auth')
export class AuthController {
  private readonly frontendUrl: string;
  private readonly sessionMaxAge: number;

  private readonly logger: AppLoggerService;

  constructor(
    private authService: AuthService,
    private readonly googleAuth: GoogleAuthService,
    private readonly spotifyUnlink: SpotifyUnlinkService,
    private readonly emailVerification: EmailVerificationService,
    private readonly passwordReset: PasswordResetService,
    private readonly emailChange: EmailChangeService,
    private configService: ConfigService,
    appLogger: AppLoggerService,
  ) {
    this.logger = appLogger.child(AuthController.name);
    this.frontendUrl =
      this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000';
    this.sessionMaxAge =
      this.configService.get<number>('SESSION_MAX_AGE_SECONDS') || 604800;
  }

  @Get('login')
  @ApiOperation({ summary: 'Start Spotify OAuth flow' })
  @ApiResponse({
    status: 302,
    description: 'Redirects to Spotify authorization',
  })
  async login(@Res() res: Response) {
    const { authUrl, state } = await this.authService.startLogin();

    // The callback is a bare GET with a lax cookie, so without this a link
    // could complete someone else's sign-in in the victim's browser.
    res.cookie(
      OAUTH_STATE_COOKIE_NAME,
      state,
      getCookieOptions({ sessionMaxAge: OAUTH_STATE_TTL }),
    );

    res.redirect(authUrl);
  }

  @Get('spotify/link')
  @ApiOperation({ summary: 'Start linking Spotify to the signed-in account' })
  @ApiCookieAuth()
  @ApiResponse({ status: 302, description: 'Redirects to Spotify' })
  async spotifyLink(@Req() req: Request, @Res() res: Response) {
    const sessionId = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

    let started: { authUrl: string; state: string };
    try {
      started = await this.authService.startSpotifyLink(sessionId);
    } catch {
      // A plain navigation, so a redirect the app can explain, not a 401 page.
      return res.redirect(buildErrorRedirect(this.frontendUrl, AUTH_FAILED));
    }

    res.cookie(
      OAUTH_STATE_COOKIE_NAME,
      started.state,
      getCookieOptions({ sessionMaxAge: OAUTH_STATE_TTL }),
    );
    res.redirect(started.authUrl);
  }

  @Get('callback')
  @ApiOperation({ summary: 'Handle Spotify OAuth callback' })
  @ApiResponse({ status: 302, description: 'Redirects to frontend after auth' })
  async callback(
    @Query() params: SpotifyOAuthCallbackDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { code, state, error } = params;

    if (error) {
      res.clearCookie(OAUTH_STATE_COOKIE_NAME, getClearCookieOptions());
      return res.redirect(buildErrorRedirect(this.frontendUrl, error));
    }

    const expectedState = req.cookies?.[OAUTH_STATE_COOKIE_NAME] as
      | string
      | undefined;
    res.clearCookie(OAUTH_STATE_COOKIE_NAME, getClearCookieOptions());

    if (!expectedState || expectedState !== state) {
      this.logger.warn('OAuth callback state did not match this browser');
      return res.redirect(buildErrorRedirect(this.frontendUrl, 'auth_failed'));
    }

    try {
      const currentSessionId = req.cookies?.[SESSION_COOKIE_NAME] as
        | string
        | undefined;
      const result = await this.authService.handleCallback(
        code,
        state,
        currentSessionId,
      );

      // Linking happened from the profile, so that is where it ends.
      if (result.linked) {
        return res.redirect(`${this.frontendUrl}/profile`);
      }

      res.cookie(
        SESSION_COOKIE_NAME,
        result.sessionId,
        getCookieOptions({ sessionMaxAge: this.sessionMaxAge }),
      );
      res.redirect(this.frontendUrl);
    } catch (err) {
      this.logger.error('OAuth callback error:', err);
      res.redirect(
        buildErrorRedirect(this.frontendUrl, callbackErrorCode(err)),
      );
    }
  }

  @Get('google/login')
  @ApiOperation({ summary: 'Start Google sign-in' })
  @ApiResponse({ status: 302, description: 'Redirects to Google' })
  async googleLogin(@Res() res: Response) {
    const { authUrl, state } = await this.googleAuth.startLogin();

    // Same reason as the Spotify flow: the state must belong to this browser.
    res.cookie(
      OAUTH_STATE_COOKIE_NAME,
      state,
      getCookieOptions({ sessionMaxAge: OAUTH_STATE_TTL }),
    );

    res.redirect(authUrl);
  }

  @Get('google/link')
  @ApiOperation({ summary: 'Start linking Google to the signed-in account' })
  @ApiCookieAuth()
  @ApiResponse({ status: 302, description: 'Redirects to Google' })
  async googleLink(@Req() req: Request, @Res() res: Response) {
    const sessionId = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

    let started: { authUrl: string; state: string };
    try {
      started = await this.googleAuth.startLink(sessionId);
    } catch {
      // A plain navigation, so a redirect the app can explain, not a 401 page.
      return res.redirect(buildErrorRedirect(this.frontendUrl, AUTH_FAILED));
    }

    res.cookie(
      OAUTH_STATE_COOKIE_NAME,
      started.state,
      getCookieOptions({ sessionMaxAge: OAUTH_STATE_TTL }),
    );
    res.redirect(started.authUrl);
  }

  @Get('google/callback')
  @ApiOperation({ summary: 'Handle the redirect back from Google' })
  @ApiResponse({ status: 302, description: 'Redirects to frontend after auth' })
  async googleCallback(
    @Query() params: GoogleOAuthCallbackDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { code, state, error } = params;

    const expectedState = req.cookies?.[OAUTH_STATE_COOKIE_NAME] as
      | string
      | undefined;
    res.clearCookie(OAUTH_STATE_COOKIE_NAME, getClearCookieOptions());

    if (error) {
      return res.redirect(buildErrorRedirect(this.frontendUrl, error));
    }

    if (!code || !state || !expectedState || expectedState !== state) {
      this.logger.warn('Google callback state did not match this browser');
      return res.redirect(buildErrorRedirect(this.frontendUrl, AUTH_FAILED));
    }

    try {
      const currentSessionId = req.cookies?.[SESSION_COOKIE_NAME] as
        | string
        | undefined;
      const result = await this.googleAuth.handleCallback(
        code,
        state,
        currentSessionId,
      );

      // Linking happened from the profile, so that is where it ends.
      if (result.linked) {
        return res.redirect(`${this.frontendUrl}/profile`);
      }

      res.cookie(
        SESSION_COOKIE_NAME,
        result.sessionId,
        getCookieOptions({ sessionMaxAge: this.sessionMaxAge }),
      );
      res.redirect(this.frontendUrl);
    } catch (err) {
      this.logger.error('Google callback error:', err);
      res.redirect(
        buildErrorRedirect(this.frontendUrl, callbackErrorCode(err)),
      );
    }
  }

  @Post('session')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard, ProvisioningSessionGuard)
  @Throttle({
    [THROTTLE_START]: { limit: THROTTLE_START_LIMIT, ttl: THROTTLE_TTL },
  })
  @ApiOperation({
    summary: 'Ensure the caller has an identity, minting one if they have none',
  })
  @ApiResponse({ status: 200, type: AuthMeResponseDto })
  async ensureSession(
    @SessionId() sessionId: string,
  ): Promise<AuthMeResponseDto> {
    return this.authService.getCurrentUser(sessionId);
  }

  @Post('signup')
  @HttpCode(201)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Create an account, keeping any guest progress' })
  @ApiResponse({ status: 201, type: AuthMeResponseDto })
  @ApiResponse({ status: 409, description: 'That email is already registered' })
  async signup(
    @Body() dto: SignupDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthMeResponseDto> {
    const currentSessionId = req.cookies?.[SESSION_COOKIE_NAME] as
      | string
      | undefined;

    const sessionId = await this.authService.signup(
      dto.email,
      dto.password,
      currentSessionId,
    );
    res.cookie(
      SESSION_COOKIE_NAME,
      sessionId,
      getCookieOptions({ sessionMaxAge: this.sessionMaxAge }),
    );
    return this.authService.getCurrentUser(sessionId);
  }

  // Not 'login': that path is the Spotify OAuth start, and the proxy gates it
  // on the site password by pathname alone, method be damned.
  @Post('signin')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Sign in with an email and password' })
  @ApiResponse({ status: 200, type: AuthMeResponseDto })
  @ApiResponse({ status: 401, description: 'Email or password is incorrect' })
  async loginWithPassword(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthMeResponseDto> {
    const currentSessionId = req.cookies?.[SESSION_COOKIE_NAME] as
      | string
      | undefined;

    const sessionId = await this.authService.login(
      dto.email,
      dto.password,
      currentSessionId,
    );
    res.cookie(
      SESSION_COOKIE_NAME,
      sessionId,
      getCookieOptions({ sessionMaxAge: this.sessionMaxAge }),
    );
    return this.authService.getCurrentUser(sessionId);
  }

  @Get('me')
  @ApiOperation({ summary: 'Get current authenticated user' })
  @ApiCookieAuth()
  @ApiResponse({ status: 200, type: AuthMeResponseDto })
  async me(@SessionId() sessionId: string): Promise<AuthMeResponseDto> {
    const user = await this.authService.getCurrentUser(sessionId);
    if (!user) {
      throw new UnauthorizedException('Session expired');
    }

    return user;
  }

  @Patch('me')
  @HttpCode(200)
  @ApiOperation({ summary: 'Update current user profile' })
  @ApiCookieAuth()
  @ApiResponse({ status: 200, type: AuthMeResponseDto })
  async updateMe(
    @SessionId() sessionId: string,
    @Body() dto: PatchUserDto,
  ): Promise<AuthMeResponseDto> {
    return this.authService.updateProfile(sessionId, dto);
  }

  @Post('verify-email/resend')
  @HttpCode(202)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Send the verification link again' })
  @ApiCookieAuth()
  @ApiResponse({
    status: 202,
    description:
      'Accepted. Says nothing about whether a mail went out: an address that is already verified, or being sent to too often, gets this same answer.',
  })
  async resendVerification(@SessionId() sessionId: string): Promise<void> {
    await this.authService.resendVerificationEmail(sessionId);
  }

  @Post('verify-email/confirm')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Spend a verification link' })
  @ApiResponse({ status: 200, type: EmailVerificationResultDto })
  async confirmEmail(
    @Body() dto: ConfirmEmailDto,
    @Req() req: Request,
  ): Promise<EmailVerificationResultDto> {
    const outcome = await this.emailVerification.confirm(
      dto.token,
      req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
    );
    return {
      verified: outcome === 'done',
      signInFirst: outcome === 'sign-in-first',
    };
  }

  @Post('password-reset')
  @HttpCode(202)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Ask for a link to choose a new password' })
  @ApiResponse({
    status: 202,
    description:
      'Accepted, and deliberately says nothing else. An unknown address, an unverified one and a Spotify-only account all get this same answer, so the endpoint cannot be used to find out which addresses are registered.',
  })
  async requestPasswordReset(
    @Body() dto: RequestPasswordResetDto,
  ): Promise<void> {
    await this.passwordReset.request(dto.email);
  }

  @Post('password-reset/confirm')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Spend a reset link and set a new password' })
  @ApiResponse({ status: 200, type: PasswordResetResultDto })
  async confirmPasswordReset(
    @Body() dto: ConfirmPasswordResetDto,
  ): Promise<PasswordResetResultDto> {
    return { reset: await this.passwordReset.confirm(dto.token, dto.password) };
  }

  @Post('password')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Change the password of the signed in account' })
  @ApiCookieAuth()
  @ApiResponse({ status: 200, description: 'Password changed' })
  @ApiResponse({ status: 401, description: 'Current password is incorrect' })
  async changePassword(
    @SessionId() sessionId: string,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    await this.authService.changePassword(
      sessionId,
      dto.currentPassword,
      dto.newPassword,
    );
  }

  @Post('email-change')
  @HttpCode(202)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Ask to move the account to a new address' })
  @ApiCookieAuth()
  @ApiResponse({
    status: 202,
    description:
      'A link went to the new address. The old one stays the email until it is clicked.',
  })
  @ApiResponse({ status: 401, description: 'Current password is incorrect' })
  @ApiResponse({ status: 409, description: 'That email is already registered' })
  async requestEmailChange(
    @SessionId() sessionId: string,
    @Body() dto: RequestEmailChangeControllerDto,
  ): Promise<void> {
    await this.authService.requestEmailChange(
      sessionId,
      dto.currentPassword,
      dto.newEmail,
    );
  }

  @Post('email-change/resend')
  @HttpCode(202)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Send the link to the pending address again' })
  @ApiCookieAuth()
  @ApiResponse({ status: 202, description: 'Accepted, sent or not' })
  async resendEmailChange(@SessionId() sessionId: string): Promise<void> {
    await this.authService.resendEmailChange(sessionId);
  }

  @Delete('email-change')
  @HttpCode(204)
  @ApiOperation({ summary: 'Drop the pending address' })
  @ApiCookieAuth()
  @ApiResponse({ status: 204, description: 'Nothing is pending any more' })
  async cancelEmailChange(@SessionId() sessionId: string): Promise<void> {
    await this.authService.cancelEmailChange(sessionId);
  }

  @Delete('spotify')
  @HttpCode(204)
  @ApiOperation({ summary: 'Disconnect Spotify from the signed-in account' })
  @ApiCookieAuth()
  @ApiResponse({
    status: 204,
    description: 'Spotify is unlinked and the data it gave us is deleted',
  })
  @ApiResponse({
    status: 409,
    description: 'Spotify is the only way into this account',
  })
  async unlinkSpotify(
    @SessionId() sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.spotifyUnlink.unlink(sessionId);
    // The frontend's signed "this browser has signed in with Spotify" mark,
    // which carries the Spotify id. It is set host-only through the /api
    // proxy, so it is cleared without a domain.
    res.clearCookie(SPOTIFY_RETURN_COOKIE, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
  }

  @Post('email-change/confirm')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Spend the link sent to the new address' })
  @ApiResponse({ status: 200, type: EmailChangeResultDto })
  async confirmEmailChange(
    @Body() dto: ConfirmEmailDto,
    @Req() req: Request,
  ): Promise<EmailChangeResultDto> {
    const outcome = await this.emailChange.confirm(
      dto.token,
      req.cookies?.[SESSION_COOKIE_NAME] as string | undefined,
    );
    return {
      done: outcome === 'done',
      signInFirst: outcome === 'sign-in-first',
    };
  }

  @Post('email-change/cancel')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({
    [THROTTLE_CREDENTIALS]: {
      limit: THROTTLE_CREDENTIALS_LIMIT,
      ttl: THROTTLE_TTL,
    },
  })
  @ApiOperation({ summary: 'Spend the cancel link sent to the old address' })
  @ApiResponse({ status: 200, type: EmailChangeResultDto })
  async cancelEmailChangeByLink(
    @Body() dto: ConfirmEmailDto,
  ): Promise<EmailChangeResultDto> {
    return {
      done: await this.emailChange.cancel(dto.token),
      signInFirst: false,
    };
  }

  @Post('logout')
  @HttpCode(200)
  @ApiOperation({ summary: 'Logout and clear session' })
  @ApiCookieAuth()
  @ApiResponse({ status: 200, description: 'Successfully logged out' })
  async logout(@Req() req: Request, @Res() res: Response) {
    const sessionId = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (sessionId) {
      await this.authService.logout(sessionId);
    }

    // Logging out means forgetting this browser, device token included.
    const deviceToken = req.cookies?.[DEVICE_COOKIE_NAME] as string | undefined;
    if (deviceToken) {
      await this.authService.forgetDevice(deviceToken);
    }

    res.clearCookie(SESSION_COOKIE_NAME, getClearCookieOptions());
    res.clearCookie(DEVICE_COOKIE_NAME, getClearCookieOptions());

    res.json({ success: true });
  }
}
