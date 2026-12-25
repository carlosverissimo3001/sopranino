import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SessionId } from '../../utils/decorators/sessionId.decorator';
import { SessionGuard } from '../../utils/guards/session-guard';
import { RecapDto } from '../dto/recap.dto';
import { RecapService } from '../services/recap.service';

@ApiTags('Api')
@Controller('me/recap')
export class RecapController {
  constructor(private readonly recapService: RecapService) {}

  @Get()
  @UseGuards(SessionGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: "The player's year, across every mode" })
  @ApiResponse({ status: 200, type: RecapDto })
  async get(@SessionId() sessionId: string): Promise<RecapDto> {
    return this.recapService.get(sessionId);
  }
}
