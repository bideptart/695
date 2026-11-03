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

/* The card id to send with a payment: the chosen one when paying by card, nothing otherwise. */
export const cardIdFor = (s: LicensingSnapshot, payWith: PayWith, cardId?: string | null): string | undefined => (payWith === 'card' ? (selectedCardOf(s, cardId)?.id ?? undefined) : undefined);

/* The card the person chose, else the default one, else the first saved. Any saved card can be picked on the screen. */
export const selectedCardOf = (s: LicensingSnapshot, cardId?: string | null): CardOnFile | null => s.cards.find((c) => c.id === cardId) ?? primaryCardOf(s) ?? s.cards[0] ?? null;
