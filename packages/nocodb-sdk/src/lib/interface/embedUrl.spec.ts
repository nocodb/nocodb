import { toEmbeddableUrl } from './embedUrl';

describe('toEmbeddableUrl', () => {
  it('rewrites share and watch links to what a frame can load', () => {
    expect(toEmbeddableUrl('https://www.youtube.com/watch?v=abc&t=30s')).toBe(
      'https://www.youtube.com/embed/abc?start=30'
    );
    expect(toEmbeddableUrl('https://youtu.be/abc')).toBe(
      'https://www.youtube.com/embed/abc'
    );
    expect(toEmbeddableUrl('https://vimeo.com/123')).toBe(
      'https://player.vimeo.com/video/123'
    );
  });

  it('leaves other URLs as typed', () => {
    expect(toEmbeddableUrl('https://example.com/page')).toBe(
      'https://example.com/page'
    );
    expect(toEmbeddableUrl('not a url')).toBe('not a url');
  });
});
