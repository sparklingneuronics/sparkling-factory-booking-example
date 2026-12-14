// What stays where it is on the screen when the page changes, and what has the focus then. Only the choosing, so that it's tested without a browser; evening.js measures and scrolls.
//   used   what the host is using: typed in, under the pointer, focused or opened. The most important first, and only what's in sight
//   seen   the headings and bookings in sight, from the top down
//   Each as { one, key, top }: the element, its data-key, and where it was before the change.

const isThere = one => one.isConnected && !one.hidden;
/** What to hold, and where. A booking's key is on the page again when it has gone from a card to the evening's list, far below: following it there is what made the page jump.
 * Only the opened booking is followed, because the host is reading it. `line` is where the bar at the top ends.
 * @param {{ used: any[], seen: any[], open: string | null, find: (key: string) => any, line: number }} page @returns {{ now: any, top: number } | undefined} */
export function anchor({ used, seen, open, find, line }) {
  for (const { one, key, top } of used) {
    const now = isThere(one) ? one : key && key === open ? find(key) : null;
    if (now) return { now, top };
  }
  const stays = place => isThere(place.one), gone = seen.findIndex(({ one }) => used.some(use => use.one === one));
  const above = seen.slice(0, Math.max(gone, 0)).findLast(stays), next = seen.slice(gone + 1).find(stays);
  if (above) return { now: above.one, top: above.top };
  return next && { now: next.one, top: gone < 0 ? next.top : Math.max(seen[gone].top, line) };      // the next one takes the place of what has gone
}
/** The booking next to the one that has gone: the one after it, else the one before. */
export const neighbour = (list, at) => (at < 0 ? undefined : list.slice(at + 1).find(one => one.isConnected) ?? list.slice(0, at).findLast(one => one.isConnected));
