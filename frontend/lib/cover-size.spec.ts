import { coverAt, fill } from './cover-size';

describe('coverAt', () => {
  it('asks each catalogue for its smaller copy', () => {
    expect(
      coverAt(
        'https://cdn-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg',
        250,
      ),
    ).toBe(
      'https://cdn-images.dzcdn.net/images/cover/abc/250x250-000000-80-0-0.jpg',
    );
    expect(coverAt('https://i.scdn.co/image/ab67616d0000b27302aa', 250)).toBe(
      'https://i.scdn.co/image/ab67616d00001e0202aa',
    );
  });

  it('leaves an address it does not know alone', () => {
    expect(coverAt('https://res.cloudinary.com/a/rock.png', 250)).toBe(
      'https://res.cloudinary.com/a/rock.png',
    );
  });
});

describe('fill', () => {
  it('goes round again when there are too few', () => {
    expect(fill(['a', 'b'], 5)).toEqual(['a', 'b', 'a', 'b', 'a']);
    expect(fill([], 5)).toEqual([]);
  });
});
