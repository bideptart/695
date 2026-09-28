// Reads commits from the configured repos and moves tagged work items from OPEN to CLAIMED.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const SINCE = '2026-09-26';
const RANK = { 'OPEN': 0, 'CLAIMED': 1, 'TESTED': 2, 'CONFIRMED': 3, 'MERGED': 4, 'DEPLOYED': 5, 'LIVE VERIFIED': 6 };

function git(args, cwd) {
  return new Promise((resolve, reject) => execFile('git', args, { cwd, maxBuffer: 64 * 1024 * 1024, timeout: 120000, env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }) }, (e, out, err) => e ? reject(new Error((err || e.message).split('\n')[0])) : resolve(out)));
}
function agentOf(msg) {
  const m = /^agent:\s*(.+)$/im.exec(msg);
  if (m) return m[1].trim().split(/\s+/)[0].replace(/^./, c => c.toUpperCase());
  if (/co-authored-by:[^\n]*(claude|anthropic)/i.test(msg) || /\[claude\]/i.test(msg)) return 'Claude';
  if (/co-authored-by:[^\n]*(codex|openai)/i.test(msg) || /\[codex\]/i.test(msg)) return 'Codex';
  if (/copilot/i.test(msg)) return 'Copilot';
  if (/cursor/i.test(msg)) return 'Cursor';
  return 'By hand';
}
function idsOf(msg, known) {
  const out = new Set();
  const subject = msg.split('\n')[0];
  const m = new RegExp('^\\s*(?:\\[((?:[A-Z]{1,3}\\d{1,2}[ab]?)(?:\\s*[,\\s/+&]\\s*[A-Z]{1,3}\\d{1,2}[ab]?)*)\\]|((?:[A-Z]{1,3}\\d{1,2}[ab]?)(?:\\s*[,\\s/+&]\\s*[A-Z]{1,3}\\d{1,2}[ab]?)*)\\s*[:\\-\\u2013])').exec(subject) || [];
  const lead = m[1] || m[2] || '';
  const fixLine = (/^fix(?:-id)?s?:\s*(.+)$/im.exec(msg) || [])[1] || '';
  for (const s of [lead, fixLine]) for (const t of s.split(/[^A-Za-z0-9]+/)) if (known[t]) out.add(t);
  return [...out];
}

async function repoLog(repo, dataDir) {
  let dir = repo.path;
  if (repo.url) {
    dir = path.join(dataDir, 'mirrors', repo.name + '.git');
    if (!fs.existsSync(dir)) { fs.mkdirSync(path.dirname(dir), { recursive: true }); await git(['clone', '--mirror', '--quiet', repo.url, dir], dataDir); }
    else await git(['remote', 'update', '--prune'], dir);
  }
  const SEP = '\x1e', F = '\x1f';
  const out = await git(['log', '--all', '--since=' + SINCE, '--no-merges', '--format=' + ['%H', '%an', '%ae', '%aI', '%B'].join(F) + SEP], dir);
  const branchOf = {};
  return out.split(SEP).map(s => s.replace(/^\n/, '')).filter(Boolean).map(rec => {
    const [sha, name, email, date, body] = rec.split(F);
    return { sha, repo: repo.name, author: name, email, date, msg: (body || '').trim() };
  });
}

async function collect(state, dataDir) {
  const cfgFile = path.join(dataDir, 'config.json');
  const cfg = fs.existsSync(cfgFile) ? JSON.parse(fs.readFileSync(cfgFile, 'utf8')) : { repos: [] };
  const known = state.items;
  const seen = new Set(state.commits.map(c => c.repo + ':' + c.sha));
  const alias = cfg.authors || {};
  let newCommits = 0, claimed = 0; const errors = [];
  for (const repo of cfg.repos || []) {
    let log;
    try { log = await repoLog(repo, dataDir); } catch (e) { errors.push(repo.name + ': ' + e.message); continue; }
    for (const c of log) {
      if (seen.has(c.repo + ':' + c.sha)) continue;
      const ids = idsOf(c.msg, known);
      const who = alias[c.email] || alias[c.author] || c.author;
      const rec = { sha: c.sha, repo: c.repo, who, email: c.email, date: c.date, subject: c.msg.split('\n')[0].slice(0, 200), ids, agent: agentOf(c.msg), module: ids.length ? known[ids[0]].module : null };
      state.commits.push(rec); seen.add(c.repo + ':' + c.sha); newCommits++;
      for (const id of ids) {
        const it = known[id];
        it.commits = (it.commits || []).concat(rec.repo + ':' + rec.sha.slice(0, 8));
        it.people = [...new Set((it.people || []).concat(who))];
        it.agents = [...new Set((it.agents || []).concat(rec.agent))];
        if (RANK[it.status] < RANK['CLAIMED']) {
          it.status = 'CLAIMED';
          it.history.push({ at: c.date, status: 'CLAIMED', by: who + ' (' + rec.agent + ')', note: rec.repo + ' ' + rec.sha.slice(0, 8) + ': ' + rec.subject });
          state.events.push({ at: c.date, type: 'claim', id, text: who + ' claimed ' + id + ' in ' + rec.repo });
          claimed++;
        }
      }
    }
  }
  state.commits.sort((a, b) => a.date < b.date ? 1 : -1);
  state.lastSync = new Date().toISOString();
  state.syncErrors = errors;
  return { changed: newCommits > 0 || errors.length > 0, newCommits, claimed, errors };
}
module.exports = { collect, idsOf, agentOf };
