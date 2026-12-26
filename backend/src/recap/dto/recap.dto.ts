import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RecapArtistDto {
  @ApiProperty({ example: 'Queen' })
  name: string;

  @ApiProperty({ description: 'Songs of theirs the player named', example: 9 })
  songsNamed: number;

  @ApiPropertyOptional({
    description: 'Their picture where a set has one, else a cover of theirs',
  })
  imageUrl?: string;
}

export class RecapSongDto {
  @ApiProperty({ example: 'Killer Queen' })
  name: string;

  @ApiProperty({ example: 'Queen' })
  artistName: string;

  @ApiPropertyOptional()
  imageUrl?: string;
}

export class RecapDto {
  @ApiProperty({ example: 2026 })
  year: number;

  @ApiProperty({
    description: 'Whether enough was played for the recap to say anything',
  })
  ready: boolean;

  @ApiProperty({ description: 'Songs left to play before it is ready' })
  songsToGo: number;

  @ApiProperty({ description: 'Songs answered, right or wrong, in every mode' })
  songsPlayed: number;

  @ApiProperty({ description: 'Songs answered right, in every mode' })
  songsNamed: number;

  @ApiProperty({ description: 'Rounds won on the first guess, at 0.1 seconds' })
  firstTryWins: number;

  @ApiProperty({ type: RecapArtistDto, isArray: true })
  topArtists: RecapArtistDto[];

  @ApiPropertyOptional({
    description: 'Covers of the songs they named, most named first',
    type: String,
    isArray: true,
  })
  covers?: string[];

  @ApiPropertyOptional({
    description: 'The latest songs won on the first guess, at 0.1 seconds',
    type: RecapSongDto,
    isArray: true,
  })
  firstTrySongs?: RecapSongDto[];

  @ApiPropertyOptional({
    description: 'Covers of the songs they named from the top decade',
    type: String,
    isArray: true,
  })
  decadeCovers?: string[];

  @ApiPropertyOptional({
    description: 'The decade most of the named songs came from',
    example: 1980,
  })
  topDecade?: number;

  @ApiProperty({ description: 'Longest daily streak in days, 0 if none' })
  bestDailyStreak: number;

  @ApiProperty({ description: 'Best speed run of the year, 0 if none' })
  bestSpeedRun: number;

  @ApiProperty({ description: 'Multiplayer rooms that reached their results' })
  roomsPlayed: number;
}
