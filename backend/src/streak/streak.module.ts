import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UserPreferencesModule } from '../user-preferences/user-preferences.module';
import { GameStatsModule } from '../game/game-stats.module';
import { StreakController } from './controllers/streak.controller';
import { StreakService } from './services/streak.service';
import { StreakQuizService } from './services/streak-quiz.service';
import { StreakQuizRepository } from './repositories/streak-quiz.repository';

@Module({
  imports: [AuthModule, UserPreferencesModule, GameStatsModule],
  controllers: [StreakController],
  providers: [StreakService, StreakQuizService, StreakQuizRepository],
  exports: [StreakService, StreakQuizService],
})
export class StreakModule {}
