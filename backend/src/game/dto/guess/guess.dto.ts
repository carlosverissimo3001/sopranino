import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsString, Min, ValidateNested } from 'class-validator';
import { IsNotNullableOptional } from '@utils/decorators/notNullableOptional.decorator';
import { toBoolean } from '@utils/transformers/toBoolean.transform';
import { Transform, Type } from 'class-transformer';
import { GuessAudioDto } from './guess-audio.dto';

export class GuessDto {
  @ApiPropertyOptional({
    description: 'The ID of the track to guess',
    type: String,
  })
  @IsNotNullableOptional()
  @IsString()
  trackId?: string;

  @ApiPropertyOptional({
    description: 'Whether the current guess is a skip',
    type: Boolean,
  })
  @IsNotNullableOptional()
  @Transform(({ obj }) => toBoolean(obj.skip))
  skip?: boolean = false;

  @ApiPropertyOptional({ description: 'Track name', type: String })
  @IsNotNullableOptional()
  @IsString()
  trackName?: string;

  @ApiPropertyOptional({ description: 'Artist name', type: String })
  @IsNotNullableOptional()
  @IsString()
  artistName?: string;

  @ApiPropertyOptional({
    description:
      'ISRC of the guessed recording, when the catalogue supplies one',
    type: String,
  })
  @IsNotNullableOptional()
  @IsString()
  isrc?: string;

  @ApiPropertyOptional({ description: 'Album name', type: String })
  @IsNotNullableOptional()
  @IsString()
  albumName?: string;

  @ApiPropertyOptional({
    description:
      'The round this answers, counted from 0. A guess for a round already played is refused rather than spent on the next one.',
    type: Number,
  })
  @IsNotNullableOptional()
  @IsInt()
  @Min(0)
  round?: number;

  @ApiPropertyOptional({ type: GuessAudioDto })
  @IsNotNullableOptional()
  @ValidateNested()
  @Type(() => GuessAudioDto)
  audio?: GuessAudioDto;
}
