/* How a row of the SMS log is read for counting: which way it went, and
   whether it failed. Shared by Messages & fax and the SMS log's figures so
   the two pages count a text the same way. */

/** Not failures: the same statuses the SMS log itself shows as normal. */
export const SMS_OK = new Set(['Delivered', 'Success', 'Pending', 'Reset']);

export const smsDirection = (row: any): 'out' | 'in' => {
  const said = String(row?.messages?.[0]?.metaData?.direction ?? row?.direction ?? '').toLowerCase();
  return said.includes('out') || said.includes('mt') ? 'out' : 'in';
};

export const smsFailed = (row: any) => {
  const status = String(row?.dlrStatus || '').trim();
  return Boolean(status) && !SMS_OK.has(status);
};
