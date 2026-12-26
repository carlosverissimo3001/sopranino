import imageLoader from './image-loader';

const deezer = (size: number) =>
  `https://cdn-images.dzcdn.net/images/cover/abc/${size}x${size}-000000-80-0-0.jpg`;

describe('imageLoader', () => {
  it('asks Deezer for the first size that is close enough', () => {
    expect(imageLoader({ src: deezer(1000), width: 48 })).toBe(deezer(56));
    expect(imageLoader({ src: deezer(1000), width: 256 })).toBe(deezer(250));
    expect(imageLoader({ src: deezer(1000), width: 640 })).toBe(deezer(500));
    expect(imageLoader({ src: deezer(1000), width: 3840 })).toBe(deezer(1000));
  });

  it('asks Spotify for a smaller cover, and leaves its other pictures', () => {
    const cover = 'https://i.scdn.co/image/ab67616d0000b27302aa';
    expect(imageLoader({ src: cover, width: 64 })).toContain(
      'ab67616d0000485102aa',
    );
    expect(imageLoader({ src: cover, width: 256 })).toContain(
      'ab67616d00001e0202aa',
    );
    expect(imageLoader({ src: cover, width: 640 })).toBe(cover);
    const avatar = 'https://i.scdn.co/image/ab6775700000ee8502aa';
    expect(imageLoader({ src: avatar, width: 64 })).toBe(avatar);
  });

  it('has Cloudinary resize, unless the address already says how', () => {
    expect(
      imageLoader({
        src: 'https://res.cloudinary.com/a/image/upload/v1/rock.png',
        width: 640,
      }),
    ).toBe(
      'https://res.cloudinary.com/a/image/upload/w_640,c_limit,f_auto,q_auto/v1/rock.png',
    );
    const sized = 'https://res.cloudinary.com/a/image/upload/w_90/v1/rock.png';
    expect(imageLoader({ src: sized, width: 640 })).toBe(sized);
  });

  it('serves our own files as they are', () => {
    expect(imageLoader({ src: '/sets/a.png', width: 640 })).toBe('/sets/a.png');
  });
});
