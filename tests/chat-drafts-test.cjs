/* The name an unsent chat message is kept under (src/lib/chat-drafts.ts).
 *
 * It used to be the conversation alone, and session storage belongs to the
 * tab, not the person: the next person to sign in on the tab and open the same
 * conversation was shown the last person's unsent words. The name now carries
 * the person. These check that one person's draft is never the draft another
 * person is given, and that the Messenger builds every draft key this way.
 *
 * Run by the core gate against a fresh bundle, from the repository root.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chatDraftKey, isDraftKeyOf } = require('./chat-drafts.build.cjs');

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) { passed += 1; return; }
  failed += 1;
  console.error(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
};

const ADA = 'aaaaaaaa-0000-0000-0000-000000000001';
const GRACE = 'bbbbbbbb-0000-0000-0000-000000000002';
const CHAT = `${ADA}_${GRACE}`;

is('a draft is one person\'s, in one conversation', chatDraftKey(ADA, CHAT), `${ADA}:${CHAT}_main`);
is('inside a thread it is under that message', chatDraftKey(ADA, CHAT, 'msg-7'), `${ADA}:${CHAT}_msg-7`);
is('no thread is the main one', [chatDraftKey(ADA, CHAT, ''), chatDraftKey(ADA, CHAT, null), chatDraftKey(ADA, CHAT, undefined)], [`${ADA}:${CHAT}_main`, `${ADA}:${CHAT}_main`, `${ADA}:${CHAT}_main`]);

/* The point of it: the same conversation, two people, two different drafts. */
is('the same conversation is a different draft for somebody else', chatDraftKey(ADA, CHAT) === chatDraftKey(GRACE, CHAT), false);
is('and what the last person left under the old name is nobody\'s', [`${CHAT}_main` === chatDraftKey(ADA, CHAT), `${CHAT}_main` === chatDraftKey(GRACE, CHAT)], [false, false]);

/* A store as it could be found in a tab: Ada's draft, and one from before this
   rule. Grace signs in on that tab and opens the same conversation. */
{
  const left = { [chatDraftKey(ADA, CHAT)]: { message: 'Ada, half a message' }, [`${CHAT}_main`]: { message: 'older, with no name on it' } };
  is('the next person on the tab is handed neither', left[chatDraftKey(GRACE, CHAT)], undefined);
  is('Ada, back on the same tab, is handed her own', left[chatDraftKey(ADA, CHAT)], { message: 'Ada, half a message' });
  is('which keys are whose', Object.keys(left).map((key) => [isDraftKeyOf(key, ADA), isDraftKeyOf(key, GRACE)]), [[true, false], [false, false]]);
}

/* With nobody known there is no key, and the Messenger keeps no draft under ''. */
is('nobody known: no key', [chatDraftKey('', CHAT), chatDraftKey(undefined, CHAT), chatDraftKey(null, CHAT), chatDraftKey({}, CHAT)], ['', '', '', '']);
is('no conversation: no key', [chatDraftKey(ADA, ''), chatDraftKey(ADA, undefined)], ['', '']);
is('nobody owns a key when nobody is known', [isDraftKeyOf(`${ADA}:x_main`, ''), isDraftKeyOf(':x_main', ''), isDraftKeyOf(null, ADA)], [false, false, false]);

/* ---- the Messenger builds every draft key this way ---------------------------- */
{
  const read = (...parts) => fs.readFileSync(path.join(process.cwd(), 'src', ...parts), 'utf8').replace(/\r\n/g, '\n');
  const chat = read('pages', 'messenger', 'chat', 'index.tsx');
  const list = read('pages', 'messenger', 'index.tsx');
  is('the composer\'s key carries the person', /const currentDraftKey = useMemo\(\s*\(\) => chatDraftKey\(meetingActorUuid, currentChat\?\.chatId, parentMsgId \|\| 'main'\)/.test(chat), true);
  is('so does the conversation list\'s', /const draftKey = chatDraftKey\(user\?\.uuid, chat\?\.chatId\);/.test(list), true);
  const byHand = [chat, list].flatMap((text) => text.match(/`\$\{[^`]*chatId[^`]*\}_(?:main|\$\{[^`]*\})`/g) || []);
  is('and no key is built from the conversation alone any more', byHand, []);
  is('a draft is not written once there is no session', /if \(!hasSessionForDrafts\(\)\) return;/.test(chat), true);
  is('and the drafts in memory go when the person is forgotten', /window\.addEventListener\(PERSON_FORGOTTEN_EVENT, forgetAllDrafts\)/.test(chat), true);
  const provider = read('context', 'user-context.tsx');
  is('a tab that hears its session is gone forgets its own drafts before it reloads',
    /forgetPersonInThisTab\(\);[\s\S]*window\.location\.reload\(\);/.test(provider.slice(provider.indexOf('const onStorage'))), true);
}

console.log(`chat-drafts: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
