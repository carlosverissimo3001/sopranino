import { ApiProperty } from '@nestjs/swagger';

export class EmailVerificationResultDto {
  @ApiProperty({
    example: false,
    description:
      'Whether the link was live. False covers wrong, expired and already used alike: all three mean the same thing to whoever is holding it.',
  })
  verified: boolean;

  @ApiProperty({
    example: false,
    description:
      'The link is good, but several accounts are waiting on the address and this browser is signed in to none of them. Sign in to one and open it again.',
  })
  signInFirst: boolean;
}
