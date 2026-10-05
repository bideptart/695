/* Paging, in words. No React and no I/O (tests/backoffice-kit-test.cjs). */

/** "51–100 of 1,240". The total is left off when the server did not send one. */
export const pageWords = (total: number | null, page: number, limit: number, shown: number): string => {
  if (shown === 0) return total === 0 || total === null ? "Nothing to show" : "No rows on this page";
  const from = (page - 1) * limit + 1;
  const to = from + shown - 1;
  const of = total === null ? "" : ` of ${total.toLocaleString("en-US")}`;
  return `${from.toLocaleString("en-US")}–${to.toLocaleString("en-US")}${of}`;
};

/** The last page, or null when the server sent no total to work it out from. */
export const lastPage = (total: number | null, limit: number): number | null =>
  total === null || limit <= 0 ? null : Math.max(1, Math.ceil(total / limit));

/** Whether there is a next page: by the total when there is one, else by a full page. */
export const hasNextPage = (total: number | null, page: number, limit: number, shown: number): boolean => {
  const last = lastPage(total, limit);
  return last === null ? shown >= limit : page < last;
};
