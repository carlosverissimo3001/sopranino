import { AuthService } from '../../auth/services/auth.service';
import { UserPreferencesRepository } from '../repositories/user-preferences.repository';
import { UserPreferencesService } from './user-preferences.service';

describe('UserPreferencesService', () => {
  const repository = { findByUserId: jest.fn(), upsert: jest.fn() };
  const service = new UserPreferencesService(
    {} as AuthService,
    repository as unknown as UserPreferencesRepository,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    repository.findByUserId.mockResolvedValue({ timezone: 'UTC' });
  });

  describe('setTimezone', () => {
    it('saves a zone the player was not in before', async () => {
      await service.setTimezone('me', 'Pacific/Auckland');
      expect(repository.upsert).toHaveBeenCalledWith('me', {
        timezone: 'Pacific/Auckland',
      });
    });

    it('writes nothing when it is the one already saved', async () => {
      await service.setTimezone('me', 'UTC');
      expect(repository.upsert).not.toHaveBeenCalled();
    });

    it('ignores the made-up zone a browser sends when it cannot tell', async () => {
      await service.setTimezone('me', 'Etc/Unknown');
      expect(repository.upsert).not.toHaveBeenCalled();
    });
  });
});
