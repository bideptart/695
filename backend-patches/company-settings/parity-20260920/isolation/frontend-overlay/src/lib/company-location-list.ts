/** Complete location list for the company screen; a failed page is never a partial success. */
export const isMainLocation = (value: unknown): boolean =>
  value === true || value === 1 || value === '1' || value === 'true';

export async function loadCompanyLocations(fetchPage: (body: any) => Promise<any>): Promise<any[]> {
  const rows: any[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= 10000; page += 1) {
    const response = await fetchPage({ page, length: 200, limit: 200, sort_col: 'id', sort_dir: 'ASC' });
    const result = response?.data?.data?.result;
    if (!Array.isArray(result?.rows)) throw new Error('The location list could not be loaded.');
    let added = 0;
    for (const row of result.rows) {
      if (row?.uuid && !seen.has(row.uuid)) { seen.add(row.uuid); rows.push(row); added += 1; }
    }
    const totalPages = Number(result.totalPages);
    if (Number.isSafeInteger(totalPages) && totalPages >= 0) {
      if (page >= totalPages) return rows;
    } else if (result.rows.length < 200) return rows;
    if (!added) throw new Error('The location list stopped before all pages were loaded. Try again.');
  }
  throw new Error('There are too many locations to load at once.');
}
