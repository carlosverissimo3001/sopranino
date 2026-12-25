import { AuthModule } from '@auth/auth.module';
import { TrackService } from './services/track.service';
import { TrackRepository } from './repositories/track.repository';
import { LastfmService } from './services/lastfm.service';
import { TrackArtistsService } from './services/track-artists.service';
import { CoverHintService } from './services/cover-hint.service';
import { SpotifyModule } from '@spotify/spotify.module';
import { Module } from '@nestjs/common';

@Module({
  imports: [AuthModule, SpotifyModule],
  providers: [
    TrackService,
    TrackRepository,
    LastfmService,
    TrackArtistsService,
    CoverHintService,
  ],
  exports: [
    TrackService,
    TrackRepository,
    LastfmService,
    TrackArtistsService,
    CoverHintService,
  ],
})
export class TrackModule {}
