const Module = require('module'); const path = require('path');
const state = { sections: {}, users: [], row: null, gemini: null, updates: [], recap: null };
const stubs = {
  '../../config/database': { sequelize: { query: async (sql, opts) => {
      if (/company_settings/.test(sql)) { const s = state.sections[opts.replacements.section]; return [s === undefined ? [] : [{ settings: JSON.stringify(s) }]]; }
      if (/user_template/.test(sql)) return [[]];
      if (/FROM users/.test(sql)) return [state.users];
      if (/FROM \w+\.call_history/.test(sql)) return [state.row ? [state.row] : []];
      if (/^UPDATE/.test(sql.trim())) { state.updates.push(opts.replacements); return [[], 1]; }
      return [[]]; } } },
  '../../models/Company': { __esModule: true, default: { findOne: async () => ({ uuid: 'co', db_name: 'mcm_test', name: 'Test', website_uuid: 'w' }) } },
  '../../helpers/CommonHelper': { __esModule: true, default: { getAiDetails: async () => ({ chat_model: 'gemini-x', llm_gemini_key: 'k' }) } },
  '../../services/ai/AiCallRecapService': { generateRecap: async (args) => (state.recap = args, { summary: 'They discussed a port request.', sentiment: { positive: 20, neutral: 30, negative: 50 } }) },
  'axios': { __esModule: true, default: { post: async () => ({ data: { candidates: [{ content: { parts: [{ text: state.gemini }] } }] } }) } },
};
const orig = Module._load; Module._load = function (r, p, ...rest) { return stubs[r] || orig.call(this, r, p, ...rest); };
const C = require(process.env.CTRL).default;
const call = (fn, body) => new Promise((resolve) => { const res = { status(s) { this.s = s; return this; }, json(b) { resolve({ status: this.s, body: b }); } }; fn({ body }, res); });
(async () => {
  let fails = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
  const base = { company_uuid: 'co', call_uuid: 'u1', file_name: 'u1.wav', audio_base64: 'QUJD' };
  state.row = { direction: 'Outbound', extension: '1000', contact_name: 'Plumber Test', caller_id_number: '16059713935' };
  state.users = [{ uuid: 'p1', first_name: 'sushil', last_name: 'yadav', settings: JSON.stringify({}) }];
  state.gemini = JSON.stringify([{ speaker: 'Agent', start: '0:00', end: '0:04', text: 'Hello, this is sushil.' }, { speaker: 'Customer', start: '0:05', end: '0:09', text: 'Hi, I want to port my number.' }]);
  // 1. nothing set -> off
  state.sections = {}; let r = await call(C.transcribe, base); ok('no rule anywhere -> skipped', r.body.data.skipped && !r.body.data.transcript_document);
  // 2. company on, apply+locked -> transcript, monitoring off
  state.sections = { transcription: { enabled: true, apply: true, locked: true } }; r = await call(C.transcribe, base);
  ok('company transcription for everyone -> document', r.body.data.transcript_document && r.body.data.transcript_document.speaker.length === 2);
  ok('agent turn carries the person name', r.body.data.transcript_document.speaker[0].speakerDetails.userName === 'sushil yadav' && r.body.data.transcript_document.speaker[0].speakerDetails.role === 'agent');
  ok('customer turn carries the contact name', r.body.data.transcript_document.speaker[1].speaker === 'Plumber Test');
  ok('clock times', r.body.data.transcript_document.speaker[1].start_time === '00:00:05');
  ok('word counts', r.body.data.transcript_document.speaker_word[1].wordCount === 7);
  ok('monitoring off without its rule', r.body.data.monitoring === false);
  // 3. company apply (not locked), person opted out -> skipped
  state.sections = { transcription: { enabled: true, apply: true, locked: false } }; state.users[0].settings = JSON.stringify({ transcription: { enabled: false } });
  r = await call(C.transcribe, base); ok('apply only, person off -> skipped', !!r.body.data.skipped);
  // 4. company locked+apply, person off -> still transcribed
  state.sections = { transcription: { enabled: true, apply: true, locked: true } }; r = await call(C.transcribe, base); ok('locked beats person off', !!r.body.data.transcript_document);
  // 5. legacy bare boolean company + person on -> monitoring on
  state.sections = { transcription: true, ai_call_monitoring: { enabled: true, override: true } }; state.users[0].settings = JSON.stringify({ transcription: { enabled: true } });
  r = await call(C.transcribe, base); ok('bare boolean company + monitoring override -> monitoring true', r.body.data.monitoring === true && !!r.body.data.transcript_document);
  // 6. no speech
  state.gemini = '[]'; r = await call(C.transcribe, base); ok('no speech -> no document, note', !r.body.data.transcript_document && /empty/.test(r.body.data.notes.join()));
  // 7. monitor writes sentiment
  r = await call(C.monitor, { company_uuid: 'co', call_uuid: 'u1', transcript_file: 'u1_transcript.json' });
  ok('monitor calls the recap with the file', state.recap.transcriptFile === 'u1_transcript.json' && state.recap.force === false);
  ok('monitor writes negative sentiment', r.body.data.label === 'negative' && state.updates.some(u => u.label === 'negative' && u.score === -50));
  r = await call(C.monitor, { company_uuid: 'co', call_uuid: 'u1', transcript_file: '../x.json' }); ok('path in transcript_file refused', r.status === 422);
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
