import { EventSetService } from './event-set.service';
import { EVENT_SETS } from '../event.constants';

const [event] = EVENT_SETS;
const DURING = event.endsAt.getTime() - 1;
const total = event.songs.length;

function build(trackCount = 0) {
  const repository = {
    upsert: jest.fn().mockResolvedValue({ id: 'set', trackCount }),
  };
  const deezer = {
    track: jest.fn((id: number) =>
      Promise.resolve({ ok: true, body: { id, release_date: '2026-01-01' } }),
    ),
  };
  const members = {
    resolve: jest.fn((tracks: { id: number }[]) =>
      Promise.resolve(tracks.map(({ id }) => ({ trackId: `dz:${id}` }))),
    ),
  };
  const trackGroups = { replaceMembers: jest.fn() };
  const logger = { child: () => ({ log: jest.fn(), warn: jest.fn() }) };
  const service = new EventSetService(
    repository as never,
    deezer as never,
    members as never,
    trackGroups as never,
    logger as never,
  );
  return { service, repository, deezer, members, trackGroups };
}

describe('EventSetService', () => {
  it('fills a set that is on, with the year each song came out', async () => {
    const { service, members, trackGroups } = build();

    await service.fillCurrent(DURING);

    const [tracks] = members.resolve.mock.calls[0];
    expect(tracks).toHaveLength(total);
    expect(tracks[0]).toMatchObject({ release_date: `${event.songs[0][1]}` });
    expect(trackGroups.replaceMembers).toHaveBeenCalledTimes(EVENT_SETS.length);
  });

  it('asks Deezer nothing for a set that is already full', async () => {
    const { service, repository, deezer } = build(200);

    await service.fillCurrent(DURING);

    // Its dates and cover are still written, or a release could not move them.
    expect(repository.upsert).toHaveBeenCalledTimes(EVENT_SETS.length);
    expect(deezer.track).not.toHaveBeenCalled();
  });

  it('leaves a set alone once it is over', async () => {
    const { service, repository } = build();

    await service.fillCurrent(event.endsAt.getTime());

    expect(repository.upsert).not.toHaveBeenCalled();
  });

  it('goes without a song Deezer has dropped', async () => {
    const { service, deezer, members } = build();
    deezer.track.mockResolvedValueOnce({ ok: false, code: 800 } as never);

    await service.fillCurrent(DURING);

    expect(members.resolve.mock.calls[0][0]).toHaveLength(total - 1);
  });

  it('stores nothing and fails the job when Deezer is silent', async () => {
    const { service, deezer, trackGroups } = build();
    deezer.track.mockResolvedValue({ ok: false } as never);

    await expect(service.fillCurrent(DURING)).rejects.toThrow(event.slug);
    expect(trackGroups.replaceMembers).not.toHaveBeenCalled();
  });

  it('holds no song twice, in any event', () => {
    for (const { songs } of EVENT_SETS) {
      expect(new Set(songs.map(([id]) => id)).size).toBe(songs.length);
    }
  });
});
