import { VALIDATION_CONFIG } from '@utils/validators/validators';
import { StartGameDto } from './game/start-game.dto';
import { GuessDto } from './guess/guess.dto';

/**
 * The site goes live before the API does, and the API refuses a body with a
 * field it does not know. So a new field has to be accepted a deploy early.
 */
describe('fields the site sends', () => {
  const accept = (body: object, metatype: new () => object) =>
    VALIDATION_CONFIG.transform(body, { type: 'body', metatype });

  const guess = { trackName: 'Song', artistName: 'Artist' };

  it('takes a guess with the round it answers, and one without', async () => {
    await expect(accept({ ...guess, round: 0 }, GuessDto)).resolves.toEqual(
      expect.objectContaining({ round: 0 }),
    );
    await expect(accept(guess, GuessDto)).resolves.toBeDefined();
  });

  it('refuses a round that is not one', async () => {
    await expect(accept({ ...guess, round: -1 }, GuessDto)).rejects.toThrow();
  });

  it('takes a start with a timezone, and one without', async () => {
    const start = { mode: 'DAILY' };
    await expect(
      accept({ ...start, timezone: 'Europe/Lisbon' }, StartGameDto),
    ).resolves.toEqual(expect.objectContaining({ timezone: 'Europe/Lisbon' }));
    await expect(accept(start, StartGameDto)).resolves.toBeDefined();
  });
});
