/* How a row of the SMS log is read for counting: which way it went, and
   whether it failed. Shared by Messages & fax and the SMS log's figures so
   the two pages count a text the same way. */

/** Not failures: the same statuses the SMS log itself shows as normal. */
export const SMS_OK = new Set(['Delivered', 'Success', 'Pending', 'Reset']);

/* Each log row is ONE message (did_message_lists) with its thread joined as
   `messages`. The thread's metaData carries the thread's first direction and
   its LAST message's time, so the message's own direction and createdAt come
   first; the thread is only a fallback for rows that lack them. */
export const smsDirection = (row: any): 'out' | 'in' => {
  const said = String(row?.direction ?? row?.messages?.[0]?.metaData?.direction ?? '').toLowerCase();
  return said.includes('out') || said.includes('mt') ? 'out' : 'in';
};

/** When this message was sent or received. */
export const smsTime = (row: any) => row?.createdAt ?? row?.messages?.[0]?.metaData?.timestamp;

/* The SMS log keeps to a date range only through filter [{ key: 'date' }]
   (UTC days); filter_date is ignored by the list. Both are sent. */
export const smsDateFilter = (from?: string, to?: string) =>
  from && to ? [{ key: 'date', value: { from: String(from).slice(0, 10), to: String(to).slice(0, 10) } }] : [];

export const smsFailed = (row: any) => {
  const status = String(row?.dlrStatus || '').trim();
  return Boolean(status) && !SMS_OK.has(status);
};
