/* node:test — run: npx esbuild src/lib/number-price.test.ts --bundle --platform=node --format=cjs --outfile=/tmp/number-price.test.cjs && node --test /tmp/number-price.test.cjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthlyPriceLabel, priceNote, selectionTotalLabel, NOT_AVAILABLE } from './number-price';

test('a known price is shown as money per month', () => {
  assert.equal(monthlyPriceLabel({ original_price: 4 }), '$4.00 a month');
  assert.equal(monthlyPriceLabel({ original_price: '2.5' }), '$2.50 a month');
});

test('an unknown price is said, never rendered as $0', () => {
  for (const b of [undefined, null, {}, { original_price: null }, { original_price: '' }, { original_price: 'abc' }, { original_price: -1 }]) {
    assert.equal(monthlyPriceLabel(b as any), NOT_AVAILABLE);
  }
});

test('the note explains the pro-rated first period when it differs', () => {
  assert.equal(priceNote({ original_price: 4, prorated_cost: 1.6, remaining_days: 12 }),
    'Each number costs $4.00 a month. For the 12 days left in this billing period you pay $1.60 per number, then the full monthly price.');
  assert.equal(priceNote({ original_price: 4, prorated_cost: 4, remaining_days: 30 }), 'Each number costs $4.00 a month.');
  assert.equal(priceNote({ original_price: 4 }), 'Each number costs $4.00 a month.');
  assert.equal(priceNote({}), '');
});

test('the selection total multiplies count by the monthly price', () => {
  assert.equal(selectionTotalLabel(3, { original_price: 4 }), '3 numbers × $4.00 = $12.00 a month');
  assert.equal(selectionTotalLabel(1, { original_price: 4 }), '1 number × $4.00 = $4.00 a month');
  assert.equal(selectionTotalLabel(0, { original_price: 4 }), '');
  assert.equal(selectionTotalLabel(2, {}), '');
});
