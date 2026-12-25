import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RecapController } from './controllers/recap.controller';
import { RecapRepository } from './repositories/recap.repository';
import { RecapService } from './services/recap.service';

@Module({
  imports: [AuthModule],
  controllers: [RecapController],
  providers: [RecapService, RecapRepository],
})
export class RecapModule {}
