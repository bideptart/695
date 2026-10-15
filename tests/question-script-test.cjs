/* Question scripts (12 Oct 2026).
 *
 * 1. src/lib/question-script.ts: a question script lives inside `script`
 *    (the only content field call-script/upsert accepts) and comes back out
 *    the same; the older rich-text kind is never mistaken for one; answers are
 *    keyed so the existing validation and save path take them; the outcome
 *    suggestion; the builder's problems.
 * 2. src/lib/script-answers-save.ts: a server that refuses `script_answers` /
 *    `scriptId` still gets the outcome saved, with the answers as a note.
 *
 * Built by scripts/test-core-regressions.mjs into question-script.build.cjs
 * and script-answers-save.build.cjs beside this file.
 */
const assert = require('node:assert/strict');
const qsLib = require('./question-script.build.cjs');
const saveLib = require('./script-answers-save.build.cjs');
const {
  QUESTION_SCRIPT_NODE,
  exampleQuestionScript,
  surveyQuestionScript,
  blankQuestionScript,
  toStoredScript,
  questionScriptOf,
  isQuestionScriptRow,
  questionInputs,
  questionKey,
  suggestOutcome,
  questionScriptProblems,
  stepsOf,
} = qsLib;

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

check('round trip through `script`', () => {
  const qs = exampleQuestionScript();
  const stored = toStoredScript({ ...qs, status: 'published' });
  assert.equal(stored[0].type, QUESTION_SCRIPT_NODE);
  assert.ok(stored.length > 1, 'readable paragraphs follow the data node');
  assert.ok(stored.slice(1).every((n) => n.type === 'paragraph' && n.children[0].text));
  /* JSON round trip, as the server stores it. */
  const back = questionScriptOf({ script: JSON.parse(JSON.stringify(stored)) });
  assert.equal(back.status, 'published');
  assert.equal(stepsOf(back).length, stepsOf(qs).length);
  assert.deepEqual(back.sections[1].questions[1].options, qs.sections[1].questions[1].options);
  assert.equal(JSON.stringify(stored).includes('undefined'), false);
});

check('only plain values are stored (no empty objects for the Mixed path)', () => {
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === 'object') {
      assert.ok(Object.keys(v).length > 0, 'empty object');
      Object.values(v).forEach(walk);
    }
  };
  walk(toStoredScript(surveyQuestionScript()));
});

check('the older kind is never a question script', () => {
  assert.equal(isQuestionScriptRow({ script: [{ type: 'paragraph', children: [{ text: 'Hi' }] }] }), false);
  assert.equal(isQuestionScriptRow({ script: null }), false);
  assert.equal(isQuestionScriptRow({}), false);
  assert.equal(isQuestionScriptRow({ script: JSON.stringify(toStoredScript(blankQuestionScript())) }), true);
});

check('a draft stays a draft', () => {
  assert.equal(questionScriptOf({ script: toStoredScript(blankQuestionScript()) }).status, 'draft');
});

check('answers are keyed by "save as", else by the words', () => {
  const qs = exampleQuestionScript();
  const inputs = questionInputs(qs);
  const keys = inputs.map((i) => i.key);
  assert.ok(keys.includes('renewal_interest'));
  assert.ok(keys.includes('start_date'));
  assert.ok(keys.includes('is_now_a_good_time'));
  /* "say" steps record nothing. */
  assert.equal(inputs.length, stepsOf(qs).filter((s) => s.question.answer !== 'say').length);
  const renewal = inputs.find((i) => i.key === 'renewal_interest');
  assert.equal(renewal.kind, 'dropdown');
  assert.deepEqual(renewal.options, ['Yes', 'Maybe', 'No']);
  assert.equal(renewal.required, true);
  /* Tokens do not leak into keys. */
  assert.equal(questionKey({ id: 'x', text: 'Hi {{Customer.FirstName}}?', answer: 'yesno' }), 'hi_customer_first_name');
});

check('the outcome suggestion: the last answered question that suggests one wins', () => {
  const qs = exampleQuestionScript();
  assert.equal(suggestOutcome(qs, {}), null);
  assert.equal(suggestOutcome(qs, { is_now_a_good_time: 'Call back later' }).outcome, 'Interested — call back');
  assert.equal(suggestOutcome(qs, { is_now_a_good_time: 'Call back later', renewal_interest: 'Yes' }).outcome, 'Sale');
  assert.equal(suggestOutcome(qs, { is_now_a_good_time: 'Yes' }), null);
});

check('problems are named in plain words', () => {
  assert.deepEqual(questionScriptProblems(blankQuestionScript()).map((p) => p.message), ['Add at least one question.']);
  assert.deepEqual(questionScriptProblems(exampleQuestionScript()), []);
  const bad = {
    version: 1,
    status: 'draft',
    sections: [
      {
        id: 's1',
        title: '',
        questions: [
          { id: 'q1', text: '', answer: 'say' },
          { id: 'q2', text: 'Pick', answer: 'choice', options: [{ label: 'A' }] },
          { id: 'q3', text: 'One', answer: 'text', saveAs: 'Same' },
          { id: 'q4', text: 'Two', answer: 'number', saveAs: 'same' },
        ],
      },
    ],
  };
  const ids = questionScriptProblems(bad).map((p) => p.id);
  assert.ok(ids.includes('s1'));
  assert.ok(ids.includes('q1'));
  assert.ok(ids.includes('q2'));
  assert.ok(ids.includes('q4'));
});

/* ---- the save through a server that refuses the keys ---- */
const refusal = (key) => ({ response: { status: 422, data: { error: { message: `"${key}" is not allowed` } } } });
const run = async (server, payload, note) => {
  saveLib.forgetRefusedKeys();
  const sent = [];
  const reported = [];
  let result;
  try {
    result = await saveLib.saveWithScriptAnswers(
      async (body, quiet) => {
        sent.push({ body, quiet });
        return server(body);
      },
      payload,
      note,
      (m) => reported.push(m),
    );
  } catch (e) {
    result = e;
  }
  return { sent, reported, result };
};
const NOTE = { note: 'Script answers — Renewal interest: Yes', name: 'Ada', extension: '1001', user_uuid: 'u1', createdAt: 'x' };

(async () => {
  {
    /* Today's campaign-api: both keys refused; the note is accepted. */
    const server = async (body) => {
      if ('scriptId' in body) throw refusal('scriptId');
      if ('script_answers' in body) throw refusal('script_answers');
      return 'saved';
    };
    const r = await run(server, { source: 'LEAD', script_answers: { renewal_interest: 'Yes' }, scriptId: '64aa000000000000000000aa' }, NOTE);
    assert.equal(r.result, 'saved');
    const last = r.sent[r.sent.length - 1].body;
    assert.equal('script_answers' in last, false);
    assert.equal('scriptId' in last, false);
    assert.deepEqual(last.note, NOTE);
    assert.deepEqual(r.reported, []);
    assert.equal(r.sent[0].quiet, true);
    passed += 1;
  }
  {
    /* The next save on the same page goes straight to the fallback. */
    const server = async (body) => {
      if ('scriptId' in body || 'script_answers' in body) throw refusal('scriptId');
      return 'saved';
    };
    await run(server, { source: 'LEAD', scriptId: '64aa000000000000000000aa' }, null);
    const sent = [];
    await saveLib.saveWithScriptAnswers(async (body) => (sent.push(body), 'ok'), { source: 'LEAD', scriptId: '64aa000000000000000000aa' }, null, () => {});
    assert.equal(sent.length, 1);
    assert.equal('scriptId' in sent[0], false);
    passed += 1;
  }
  {
    /* A patched server: one request, nothing removed, no note. */
    const r = await run(async () => 'saved', { source: 'LEAD', script_answers: { a: 1 }, scriptId: '64aa000000000000000000aa' }, NOTE);
    assert.equal(r.sent.length, 1);
    assert.equal(r.sent[0].body.script_answers.a, 1);
    assert.equal('note' in r.sent[0].body, false);
    passed += 1;
  }
  {
    /* Any other refusal is reported once and thrown, as before. */
    const err = { response: { status: 422, data: { error: { message: 'The provided Contact ID is invalid.' } } } };
    const r = await run(async () => { throw err; }, { source: 'LEAD', scriptId: '64aa000000000000000000aa' }, null);
    assert.equal(r.result, err);
    assert.deepEqual(r.reported, ['The provided Contact ID is invalid.']);
    passed += 1;
  }
  {
    /* No optional keys: sent loud (the usual toast), untouched. */
    const r = await run(async () => 'saved', { source: 'LEAD' }, null);
    assert.equal(r.sent.length, 1);
    assert.equal(r.sent[0].quiet, false);
    passed += 1;
  }
  {
    /* A route that refuses the note too still saves the outcome. */
    const server = async (body) => {
      if ('script_answers' in body) throw refusal('script_answers');
      if ('note' in body) throw refusal('note');
      return 'saved';
    };
    const r = await run(server, { source: 'QUEUE', script_answers: { a: 'x' } }, NOTE);
    assert.equal(r.result, 'saved');
    assert.equal('note' in r.sent[r.sent.length - 1].body, false);
    passed += 1;
  }
  assert.equal(saveLib.answersNoteText({ renewal_interest: 'Yes', csat: 4 }, [{ key: 'csat', label: 'CSAT' }]), 'Script answers — CSAT: 4; Renewal interest: Yes');
  passed += 1;
  console.log(`question scripts: ${passed} checks passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
