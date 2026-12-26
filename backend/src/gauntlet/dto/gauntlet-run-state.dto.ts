import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GauntletDifficulty, GauntletRunStatus } from '@prisma/client';

/**
 * The current round and its clock. Times are what is left rather than when it
 * ends, as a player's own clock may be wrong.
 */
export class GauntletRoundDto {
  @ApiProperty({ description: 'Names the round, sent back with its guess' })
  token: string;

  @ApiProperty({ description: 'Milliseconds left to answer' })
  msLeft: number;

  @ApiProperty({
    description:
      'Milliseconds the clock still waits for the audio to load. 0 once it is running.',
  })
  loadMsLeft: number;

  @ApiProperty({ description: 'Milliseconds a whole round lasts' })
  totalMs: number;

  @ApiProperty({
    description: 'How many times the snippet can be played, the first included',
  })
  maxPlays: number;
}

export class GauntletRunStateDto {
  @ApiProperty({ description: 'The gauntlet run ID' })
  runId: string;

  @ApiProperty({
    description: 'Current score (consecutive correct guesses)',
  })
  score: number;

  @ApiProperty({
    description: 'Status of the run',
    enum: GauntletRunStatus,
  })
  status: GauntletRunStatus;

  @ApiProperty({
    description: 'Difficulty level of the run',
    enum: GauntletDifficulty,
  })
  difficulty: GauntletDifficulty;

  @ApiProperty({
    description:
      'Where to fetch the snippet to guess, cut to its length. Says nothing of which track it is, and works only for this player while this round lasts.',
  })
  previewUrl: string;

  @ApiProperty({
    description: 'Snippet duration in seconds for the current track',
  })
  snippetDuration: number;

  @ApiPropertyOptional({
    description: 'The current round (while the run goes on)',
    type: GauntletRoundDto,
  })
  round?: GauntletRoundDto;
}
