// Reddit avatars by username: URLs from the server (`DayPack.avatars`, board rows), and the images
// loaded once for the 3D view's name tags (drawn on a canvas, so they must be loaded first).
const urls = new Map<string, string>();
const imgs = new Map<string, HTMLImageElement>();

export const setAvatars = (m: Record<string, string>): void => {
  for (const [name, url] of Object.entries(m)) if (url) urls.set(name, url);
};

export const avatarUrl = (name: string): string | null =>
  urls.get(name) ?? null;

/** The avatar image once it has loaded (null before, or when the player has none). */
export const avatarImg = (name: string): HTMLImageElement | null => {
  const url = urls.get(name);
  if (!url) return null;
  let im = imgs.get(name);
  if (!im) {
    im = new Image();
    im.decoding = 'async';
    im.src = url;
    imgs.set(name, im);
  }
  return im.complete && im.naturalWidth > 0 ? im : null;
};

/** A stand-in avatar (an SVG data URL) for the local glimpse's fake players (`?avatars=1`). */
export const demoAvatar = (name: string, colour: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="${colour}"/><circle cx="32" cy="26" r="13" fill="#fff" opacity=".9"/><rect x="12" y="44" width="40" height="22" rx="11" fill="#fff" opacity=".9"/><text x="32" y="31" font-family="sans-serif" font-weight="700" font-size="14" text-anchor="middle" fill="${colour}">${(name[0] ?? '?').toUpperCase()}</text></svg>`
  )}`;
