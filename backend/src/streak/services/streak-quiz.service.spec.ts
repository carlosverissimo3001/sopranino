import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthService } from '@auth/services/auth.service';
import { PrismaService } from '@prisma/prisma.service';
import { StreakQuizRepository } from '../repositories/streak-quiz.repository';
import { StreakQuizService } from './streak-quiz.service';

const USER_ID = 'user-1';
const SESSION_ID = 'session-1';
const QUESTION_ID = 'question-1';
const RIGHT = 2;
const WRONG = 0;

const mockPrismaService = { user: { updateManyAndReturn: jest.fn() } };
const mockAuthService = { getUserBySessionId: jest.fn() };
const mockQuizRepository = { findById: jest.fn(), findNextForUser: jest.fn() };

describe('StreakQuizService', () => {
  let service: StreakQuizService;
  let player: { streakFreezes: number; answeredQuestionIds: string[] };

  beforeEach(async () => {
    jest.clearAllMocks();
    player = { streakFreezes: 0, answeredQuestionIds: [] };

    mockAuthService.getUserBySessionId.mockImplementation(() =>
      Promise.resolve({ id: USER_ID, ...player }),
    );
    mockQuizRepository.findById.mockResolvedValue({
      id: QUESTION_ID,
      correctAnswerIndex: RIGHT,
      isActive: true,
    });
    // Applies the conditions the way the database does, so a test reads what
    // the player is left holding rather than which query was sent.
    mockPrismaService.user.updateManyAndReturn.mockImplementation(
      ({ where, data }) => {
        const max = where.streakFreezes?.lt ?? Infinity;
        if (
          player.answeredQuestionIds.includes(
            where.NOT.answeredQuestionIds.has,
          ) ||
          player.streakFreezes >= max
        ) {
          return Promise.resolve([]);
        }
        player.answeredQuestionIds.push(data.answeredQuestionIds.push);
        player.streakFreezes += data.streakFreezes?.increment ?? 0;
        return Promise.resolve([{ streakFreezes: player.streakFreezes }]);
      },
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StreakQuizService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: AuthService, useValue: mockAuthService },
        { provide: StreakQuizRepository, useValue: mockQuizRepository },
      ],
    }).compile();
    service = module.get(StreakQuizService);
  });

  const answer = (index: number) =>
    service.submitAnswer(SESSION_ID, QUESTION_ID, index);

  it('grants a freeze for a right answer', async () => {
    await expect(answer(RIGHT)).resolves.toEqual({
      correct: true,
      freezeEarned: true,
      freezesAvailable: 1,
      correctAnswerIndex: RIGHT,
    });
    expect(player.answeredQuestionIds).toEqual([QUESTION_ID]);
  });

  it('uses the question up on a wrong answer, so the index it reveals is worth nothing', async () => {
    await expect(answer(WRONG)).resolves.toMatchObject({
      correct: false,
      freezeEarned: false,
      freezesAvailable: 0,
    });

    await expect(answer(RIGHT)).rejects.toThrow(ConflictException);
    expect(player.streakFreezes).toBe(0);
  });

  it('grants one freeze for a question answered right twice', async () => {
    await answer(RIGHT);

    await expect(answer(RIGHT)).rejects.toThrow(ConflictException);
    expect(player.streakFreezes).toBe(1);
  });

  it('grants nothing at the maximum but still uses the question up', async () => {
    player.streakFreezes = 5;

    await expect(answer(RIGHT)).resolves.toMatchObject({
      correct: true,
      freezeEarned: false,
      freezesAvailable: 5,
    });
    expect(player.answeredQuestionIds).toEqual([QUESTION_ID]);
  });

  it('refuses a retired question without using it up', async () => {
    mockQuizRepository.findById.mockResolvedValue({
      id: QUESTION_ID,
      correctAnswerIndex: RIGHT,
      isActive: false,
    });

    await expect(answer(RIGHT)).rejects.toThrow(NotFoundException);
    expect(player).toEqual({ streakFreezes: 0, answeredQuestionIds: [] });
  });
});
