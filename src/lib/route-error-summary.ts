/**
 * One short, safe line about what failed, for the router's error page.
 *
 * Only the error's kind and message - never its stack, never the objects it
 * carries - cut to one line of at most 160 characters, so the page can say
 * "TypeError: x.map is not a function" and somebody can act on it, without
 * putting a person's data on screen. The full error goes to the console.
 */
const MAX = 160;

const oneLine = (value: unknown): string =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

const cut = (value: string): string => (value.length > MAX ? `${value.slice(0, MAX - 1)}…` : value);

export const routeErrorSummary = (error: unknown, isRouteResponse = false): string => {
  if (error === undefined || error === null) return '';
  if (isRouteResponse && typeof error === 'object') {
    const response = error as { status?: unknown; statusText?: unknown };
    return cut(oneLine([response.status, response.statusText].filter((part) => part !== undefined && part !== '').join(' ')));
  }
  if (error instanceof Error || (typeof error === 'object' && 'message' in (error as object))) {
    const named = error as { name?: unknown; message?: unknown };
    const name = oneLine(named.name);
    const message = oneLine(named.message);
    if (!message) return cut(name || 'Unknown error');
    return cut(name && name !== 'Error' ? `${name}: ${message}` : message);
  }
  if (typeof error === 'string') return cut(oneLine(error)) || 'Unknown error';
  return 'Unknown error';
};
