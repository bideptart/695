/* Money, as integers.
 *
 * platform-api holds every new money figure in micros - millionths of the
 * currency unit - in a BIGINT, and never in a float. The reason this file
 * exists is one sentence from the lane handover: a figure that quietly loses a
 * digit is how two systems stop agreeing about what a customer owes.
 */
const M = require('./micros.build.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- every digit survives ---');
t('122710 micros is 0.12271, not 0.1227', M.microsToDecimal(122710) === '0.12271');
t('one unit is 1', M.microsToDecimal(1000000) === '1');
t('one micro is 0.000001', M.microsToDecimal(1) === '0.000001');
t('zero is 0', M.microsToDecimal(0) === '0');
t('a whole number keeps no false decimals', M.microsToDecimal(2000000) === '2');
t('trailing zeroes go, real digits stay', M.microsToDecimal(1500000) === '1.5');
t('a negative keeps its sign', M.microsToDecimal(-500) === '-0.0005');
t('negative zero is just zero', M.microsToDecimal(-0) === '0');

console.log('  --- and a big figure does not turn into a float ---');
/* Beyond 2^53 a Number cannot hold the value; a string must still be exact. */
t('a very large amount is exact', M.microsToDecimal('9007199254740993000000') === '9007199254740993');
t('so is one just past the float limit', M.microsToDecimal('9007199254740993') === '9007199254.740993');

console.log('  --- what is not a figure is refused, never guessed ---');
t('null is refused', M.microsToDecimal(null) === null);
t('undefined is refused', M.microsToDecimal(undefined) === null);
t('an empty string is refused', M.microsToDecimal('') === null);
t('words are refused', M.microsToDecimal('n/a') === null);
t('a decimal is refused, because micros are whole', M.microsToDecimal(1.5) === null);
t('a numeric string is accepted', M.microsToDecimal('122710') === '0.12271');

console.log('  --- with a currency ---');
t('it prints the currency', M.formatMicros(122710) === 'USD 0.12271');
t('and the one it is told', M.formatMicros(1000000, 'GBP') === 'GBP 1');
t('nothing in, nothing out', M.formatMicros(null) === null);

console.log('  --- the fixed form rounds, and only where it is meant to ---');
t('two places, rounded up', M.formatMicrosFixed(1255000) === 'USD 1.26');
t('two places, rounded down', M.formatMicrosFixed(1254000) === 'USD 1.25');
t('a half rounds away from zero', M.formatMicrosFixed(1255000, 'USD', 2) === 'USD 1.26');
t('it pads the pennies', M.formatMicrosFixed(2000000) === 'USD 2.00');
t('it can round to whole units', M.formatMicrosFixed(1600000, 'USD', 0) === 'USD 2');
t('a small negative rounds to zero without a sign', M.formatMicrosFixed(-1000) === 'USD 0.00');

console.log('  --- adding money is adding integers ---');
t('a sum is exact', M.sumMicros([122710, 122710, 122710]) === 368130n);
t('and stays exact past the float limit', M.sumMicros(['9007199254740993', '1']) === 9007199254740994n);
t('an empty list is zero', M.sumMicros([]) === 0n);
/* One unreadable value must not be silently treated as nothing: a total that
   quietly drops a line is worse than no total. */
t('one bad value refuses the whole sum', M.sumMicros([1000000, 'n/a']) === null);
t('and so does a null', M.sumMicros([1000000, null]) === null);

console.log('  --- reading a figure somebody typed ---');
t('1.5 becomes 1500000', M.decimalToMicros('1.5') === 1500000n);
t('0.12271 becomes 122710', M.decimalToMicros('0.12271') === 122710n);
t('a whole number works', M.decimalToMicros('3') === 3000000n);
t('a negative works', M.decimalToMicros('-0.0005') === -500n);
/* Seven decimal places is more precision than micros can hold. Truncating it
   would change the number without saying so. */
t('too much precision is refused, not truncated', M.decimalToMicros('1.2345678') === null);
t('six places is the limit and is accepted', M.decimalToMicros('1.234567') === 1234567n);
t('letters are refused', M.decimalToMicros('1.2a') === null);
t('an empty string is refused', M.decimalToMicros('') === null);

console.log('  --- and it survives a round trip ---');
['0', '1', '1.5', '0.12271', '-0.0005', '1234.567891'].forEach((text) => {
  t(`${text} goes there and back`, M.microsToDecimal(M.decimalToMicros(text)) === text);
});

console.log('  --- percentages are worked out once, at the end ---');
t('a third is 33.33', M.percentOf(1, 3) === '33.33');
t('a half is 50.00', M.percentOf(500000, 1000000) === '50.00');
t('nothing over nothing is refused', M.percentOf(1, 0) === null);
t('coverage the service sent is printed as it is', M.formatCoverage(33.333) === '33.33%');
t('absent coverage stays absent', M.formatCoverage(null) === null);
t('a zero coverage is a real measurement', M.formatCoverage(0) === '0%');

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
