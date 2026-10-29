/* Is `pathname` this address or somewhere underneath it? "/a/b" is under "/a" but
   "/ab" is not. */
export const isUnder = (pathname: string | undefined, path: string | undefined): boolean =>
  Boolean(pathname && path && (pathname === path || pathname.startsWith(`${path}/`)));

/* The one entry that should be highlighted for this address: the entry whose path is
   the longest one the address is at or under, so a page that moves around inside its
   own tabs (deeper addresses) keeps its sidebar entry lit. An entry that names extra
   address pieces (`extraActiveTab`) wins when one of them appears in the address. */
export const bestActivePath = (pathname: string, entries: { path?: string; extraActiveTab?: string[] }[]): string => {
  let best = '';
  let bestScore = -1;
  for (const e of entries) {
    if (!e.path) continue;
    let score = -1;
    if (e.extraActiveTab?.some((segment) => pathname.includes(segment))) score = 10000 + e.path.length;
    else if (isUnder(pathname, e.path)) score = e.path.length;
    if (score > bestScore) {
      bestScore = score;
      best = e.path;
    }
  }
  return best;
};

