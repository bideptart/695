// Both schemas live on the same MySQL server, so one connection can write to
// both inside ONE transaction by naming the other schema. That matters for a
// wallet credit: the credit note is in mcm_control and wallet_transaction is in
// the main database, and contract 3.7 says the wallet row and companies.credits
// move together. Two pools could not have given us that.

import { config } from '../../config/env';

export function mainSchema(): string {
  const name = config().db.mainDatabase;
  if (!/^[A-Za-z0-9_$]+$/.test(name)) {
    throw new Error(`"${name}" is not a usable schema name.`);
  }
  return `\`${name}\``;
}

export function mainTable(table: string): string {
  if (!/^[A-Za-z0-9_$]+$/.test(table)) throw new Error(`"${table}" is not a usable table name.`);
  return `${mainSchema()}.\`${table}\``;
}
