/* How a charge is paid, chosen on the screen that makes it: from the wallet
   (credits) or by the card on file. The company's saved setting only decides which
   one is ticked first. */

import type { CardOnFile, LicensingSnapshot } from './types';
import type { ChargeKind } from './rules';

export type PayWith = 'credits' | 'card';

export const defaultPayWith = (s: LicensingSnapshot, kind: ChargeKind): PayWith => (s.settings.pay[kind] === 'card' ? 'card' : 'credits');

/* Only the card marked as the default is ever charged (the server never falls back to another one),
   so that is the only card the screen offers. */
export const primaryCardOf = (s: LicensingSnapshot): CardOnFile | null => s.cards.find((c) => c.primary) ?? null;
