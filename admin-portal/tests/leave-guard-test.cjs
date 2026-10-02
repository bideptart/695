/* Leaving a form with unsaved changes asks first. */
const L = require('./build/leave-guard.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

console.log('  --- nothing unsaved ---');
t('with no guard, leaving is allowed and nobody is asked', L.mayLeave(() => { throw new Error('asked'); }) === true && L.leaveQuestion() === null);
{
  const remove = L.setLeaveGuard(() => null);
  t('a guard with nothing to lose asks nothing', L.mayLeave(() => { throw new Error('asked'); }) === true);
  remove();
}

console.log('  --- unsaved changes ---');
{
  let unsaved = 2;
  const remove = L.setLeaveGuard(() => (unsaved ? `${unsaved} add-on settings are not saved. Leave without saving them?` : null));
  const asked = [];
  t('leaving asks, with the screen\'s own question', L.mayLeave((q) => { asked.push(q); return false; }) === false && asked[0] === '2 add-on settings are not saved. Leave without saving them?');
  t('"no" stays', L.mayLeave(() => false) === false);
  t('"yes" leaves', L.mayLeave(() => true) === true);
  unsaved = 0;
  t('once they are saved, nobody is asked', L.mayLeave(() => { throw new Error('asked'); }) === true);
  unsaved = 1;
  remove();
  t('a screen that has closed no longer guards anything', L.leaveQuestion() === null);
}

console.log('  --- one guard at a time ---');
{
  const removeFirst = L.setLeaveGuard(() => 'first');
  const removeSecond = L.setLeaveGuard(() => 'second');
  t('the screen that opened last is the one asked', L.leaveQuestion() === 'second');
  removeFirst();
  t('an older screen closing does not take the newer one\'s guard away', L.leaveQuestion() === 'second');
  removeSecond();
  t('and the newer one closing does', L.leaveQuestion() === null);
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
