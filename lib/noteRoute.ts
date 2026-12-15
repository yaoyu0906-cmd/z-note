/**
 * Whether the page's address is the page for note `id` under `base`
 * ("/note" or "/canvas"). Z-Note's own links encode the id ("::" becomes
 * "%3A%3A"), but a pasted or bookmarked link may not, and an exact match
 * missed those: after a rename the page stayed on the old note, and the
 * next save brought the old name back with the new text in it.
 */
export function isRouteFor(pathname: string | null | undefined, base: string, id: string): boolean {
  if (!pathname) return false;
  if (pathname === `${base}/${encodeURIComponent(id)}`) return true;
  try {
    return decodeURIComponent(pathname) === `${base}/${id}`;
  } catch {
    return false;
  }
}
