/**
 * Rewrite well-known share/watch URLs to their embeddable twins — the share
 * form is what people paste, but the sites only allow FRAMING of the embed
 * form (X-Frame-Options/frame-ancestors block the rest). Unknown shapes pass
 * through untouched.
 */
export function toEmbeddableUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }

  const host = parsed.hostname.replace(/^www\./, '');

  // youtube.com/watch?v=ID → youtube.com/embed/ID (start time carried over)
  if (
    (host === 'youtube.com' || host === 'm.youtube.com') &&
    parsed.pathname === '/watch'
  ) {
    const id = parsed.searchParams.get('v');
    if (id) {
      const start = parsed.searchParams.get('t')?.replace(/s$/, '');
      return `https://www.youtube.com/embed/${id}${
        start ? `?start=${start}` : ''
      }`;
    }
  }

  // youtu.be/ID → youtube.com/embed/ID
  if (host === 'youtu.be' && parsed.pathname.length > 1) {
    return `https://www.youtube.com/embed/${parsed.pathname.slice(1)}`;
  }

  // vimeo.com/123456789 → player.vimeo.com/video/123456789
  if (host === 'vimeo.com' && /^\/\d+$/.test(parsed.pathname)) {
    return `https://player.vimeo.com/video${parsed.pathname}`;
  }

  // loom.com/share/ID → loom.com/embed/ID
  if (host === 'loom.com' && parsed.pathname.startsWith('/share/')) {
    return `https://www.loom.com/embed/${parsed.pathname.slice(
      '/share/'.length
    )}`;
  }

  // figma.com file/proto/board/design links → figma.com/embed wrapper
  if (
    host === 'figma.com' &&
    /^\/(file|proto|board|design)\//.test(parsed.pathname)
  ) {
    return `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(
      url
    )}`;
  }

  return url;
}
