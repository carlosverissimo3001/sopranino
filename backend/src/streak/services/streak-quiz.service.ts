import { AuthService } from '@auth/services/auth.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@prisma/prisma.service';
import { MAX_FREEZES } from '../../consts';
import { CreateStreakQuestionDto } from '../dto/create-streak-question.dto';
import { QuizNextResponseDto } from '../dto/quiz-question.dto';
import { QuizResultDto } from '../dto/quiz-result.dto';
import { StreakQuestionDto } from '../dto/streak-question.dto';
import { UpdateStreakQuestionDto } from '../dto/update-streak-question.dto';
import { StreakQuizRepository } from '../repositories/streak-quiz.repository';

@Injectable()
export class StreakQuizService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly quizRepository: StreakQuizRepository,
  ) {}

  async getNextQuestion(sessionId: string): Promise<QuizNextResponseDto> {
    const user = await this.authService.getUserBySessionId(sessionId);

    if (user.streakFreezes >= MAX_FREEZES) {
      return {
        question: null,
        done: true,
        freezesAvailable: user.streakFreezes,
      };
    }

    const question = await this.quizRepository.findNextForUser(
      user.answeredQuestionIds,
    );

    if (!question) {
      return {
        question: null,
        done: true,
        freezesAvailable: user.streakFreezes,
      };
    }

    return {
      question: {
        id: question.id,
        question: question.question,
        options: question.options,
        category: question.category,
      },
      done: false,
      freezesAvailable: user.streakFreezes,
    };
  }

  async submitAnswer(
    sessionId: string,
    questionId: string,
    answerIndex: number,
  ): Promise<QuizResultDto> {
    const user = await this.authService.getUserBySessionId(sessionId);

    const question = await this.quizRepository.findById(questionId);
    if (!question?.isActive) {
      throw new NotFoundException('That question is no longer available');
    }

    const correct = answerIndex === question.correctAnswerIndex;
    const withFreeze = correct
      ? await this.recordAnswer(user.id, questionId, { grantFreeze: true })
      : null;
    // A wrong answer uses the question up too, since the reply gives the right
    // one away. So does a right answer from a player already at the maximum.
    const recorded =
      withFreeze ?? (await this.recordAnswer(user.id, questionId));

    if (!recorded) {
      throw new ConflictException('You have already answered that question');
    }

    return {
      correct,
      freezeEarned: withFreeze !== null,
      freezesAvailable: recorded.streakFreezes,
      correctAnswerIndex: question.correctAnswerIndex,
    };
  }

  /**
   * Marks the question answered. Null means nothing was written: it already
   * was, or a freeze was asked for and the player is full. Both conditions sit
   * in the update itself, because answers sent at the same time would all pass
   * a check made beforehand.
   */
  private async recordAnswer(
    userId: string,
    questionId: string,
    { grantFreeze = false } = {},
  ): Promise<{ streakFreezes: number } | null> {
    const [updated] = await this.prisma.user.updateManyAndReturn({
      where: {
        id: userId,
        NOT: { answeredQuestionIds: { has: questionId } },
        ...(grantFreeze && { streakFreezes: { lt: MAX_FREEZES } }),
      },
      data: {
        answeredQuestionIds: { push: questionId },
        ...(grantFreeze && { streakFreezes: { increment: 1 } }),
      },
      select: { streakFreezes: true },
    });
    return updated ?? null;
  }

  // --- Admin methods ---

  async listAllQuestions(): Promise<StreakQuestionDto[]> {
    const questions = await this.quizRepository.findAll();
    return questions.map(StreakQuestionDto.fromEntity);
  }

  async createQuestion(
    sessionId: string,
    dto: CreateStreakQuestionDto,
  ): Promise<StreakQuestionDto> {
    const user = await this.authService.getUserBySessionId(sessionId);

    if (dto.options.length !== 4) {
      throw new BadRequestException('Exactly 4 options are required');
    }

    const question = await this.quizRepository.create({
      question: dto.question,
      options: dto.options,
      correctAnswerIndex: dto.correctAnswerIndex,
      category: dto.category ?? 'general',
      context: dto.context ?? null,
      isActive: true,
      addedBy: user.id,
    });

    return StreakQuestionDto.fromEntity(question);
  }

  async updateQuestion(
    id: string,
    dto: UpdateStreakQuestionDto,
  ): Promise<StreakQuestionDto> {
    const existing = await this.quizRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Question not found');
    }

    if (dto.options && dto.options.length !== 4) {
      throw new BadRequestException('Exactly 4 options are required');
    }

    const updated = await this.quizRepository.update(id, dto);
    return StreakQuestionDto.fromEntity(updated);
  }

  async deleteQuestion(id: string): Promise<void> {
    const existing = await this.quizRepository.findById(id);
    if (!existing) {
      throw new NotFoundException('Question not found');
    }
    await this.quizRepository.softDelete(id);
  }
}
