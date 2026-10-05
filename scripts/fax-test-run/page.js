(function () {
  'use strict';

  var KEY = 'fax695TestRun.v1';
  var LABEL = { pass: 'Pass', fail: 'Fail', blocked: 'Blocked', '': 'Not run' };
  /* Cases that leave the allowance lowered, and the case that puts it back. */
  var LOWERED_BY = ['MON-02', 'MON-03', 'MON-04', 'MON-05', 'MON-06', 'MON-07'];
  var RESTORED_BY = 'MON-10';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---- state: kept in memory, mirrored to localStorage when it is there ---- */
  var state = { r: {}, n: {}, nb: {}, ck: {}, f: { group: '', flag: '', result: 'all' } };
  var storageWorks = true;

  function load() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') {
        ['r', 'n', 'nb', 'ck'].forEach(function (part) {
          if (saved[part] && typeof saved[part] === 'object') state[part] = saved[part];
        });
        if (saved.f && typeof saved.f === 'object') {
          state.f.group = String(saved.f.group || '');
          state.f.flag = String(saved.f.flag || '');
        }
      }
    } catch (e) {
      storageWorks = false;
    }
  }

  function save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      storageWorks = false;
    }
    var note = $('#storageNote');
    if (note) note.hidden = storageWorks;
  }

  function probeStorage() {
    try {
      window.localStorage.setItem(KEY + '.probe', '1');
      window.localStorage.removeItem(KEY + '.probe');
    } catch (e) {
      storageWorks = false;
    }
  }

  var caseEls = $$('.case');
  var byId = {};
  caseEls.forEach(function (el) { byId[el.getAttribute('data-case')] = el; });

  function resultOf(id) {
    var r = state.r[id];
    return r === 'pass' || r === 'fail' || r === 'blocked' ? r : '';
  }

  /* ---- painting ---- */
  function paintCase(el) {
    var id = el.getAttribute('data-case');
    var r = resultOf(id);
    el.setAttribute('data-r', r);
    var pill = $('[data-pill]', el);
    if (pill) pill.textContent = LABEL[r];
    var radio = document.getElementById('r-' + id + '-' + (r || 'none'));
    if (radio && !radio.checked) radio.checked = true;
    var note = document.getElementById('n-' + id);
    var text = typeof state.n[id] === 'string' ? state.n[id] : '';
    if (note && note.value !== text && document.activeElement !== note) note.value = text;
  }

  function counts(list) {
    var c = { pass: 0, fail: 0, blocked: 0, none: 0, all: list.length };
    list.forEach(function (el) {
      var r = resultOf(el.getAttribute('data-case'));
      c[r || 'none'] += 1;
    });
    return c;
  }

  function paintTally() {
    var c = counts(caseEls);
    ['all', 'pass', 'fail', 'blocked', 'none'].forEach(function (k) {
      var n = $('[data-n="' + k + '"]');
      if (n) n.textContent = String(c[k]);
    });
    ['pass', 'fail', 'blocked'].forEach(function (k) {
      var bar = $('[data-bar="' + k + '"]');
      if (bar) bar.style.width = (c.all ? (c[k] / c.all) * 100 : 0) + '%';
    });

    $$('.group').forEach(function (group) {
      var mine = $$('.case', group);
      var g = counts(mine);
      var out = $('[data-gtally]', group);
      if (!out) return;
      var done = g.pass + g.fail + g.blocked;
      if (!done) { out.textContent = 'none recorded'; return; }
      var parts = [];
      if (g.pass) parts.push(g.pass + ' pass');
      if (g.fail) parts.push(g.fail + ' fail');
      if (g.blocked) parts.push(g.blocked + ' blocked');
      if (g.none) parts.push(g.none + ' not run');
      out.textContent = parts.join(', ');
    });

    var lowered = LOWERED_BY.some(function (id) { return resultOf(id) !== ''; });
    var warn = $('#restoreWarn');
    if (warn) warn.hidden = !(lowered && resultOf(RESTORED_BY) !== 'pass');

    var ready = $$('.checks input').filter(function (box) { return box.checked; }).length;
    var ck = $('[data-cktally]');
    if (ck) ck.textContent = ready + ' of ' + $$('.checks input').length + ' ready';
  }

  /* ---- filters ---- */
  function matches(el) {
    var f = state.f;
    if (f.group && el.getAttribute('data-g') !== f.group) return false;
    var flags = (el.getAttribute('data-flags') || '').split(' ');
    if (f.flag === 'hand') {
      if (flags.indexOf('op') !== -1 || flags.indexOf('opt') !== -1) return false;
    } else if (f.flag && flags.indexOf(f.flag) === -1) {
      return false;
    }
    if (f.result && f.result !== 'all') {
      var r = resultOf(el.getAttribute('data-case')) || 'none';
      if (r !== f.result) return false;
    }
    return true;
  }

  function applyFilters() {
    var shown = 0;
    var minutes = 0;
    caseEls.forEach(function (el) {
      var ok = matches(el);
      if (ok) {
        el.removeAttribute('data-hide');
        shown += 1;
        minutes += Number(el.getAttribute('data-min')) || 0;
      } else {
        el.setAttribute('data-hide', '');
      }
    });
    $$('.group').forEach(function (group) {
      var any = $$('.case', group).some(function (el) { return !el.hasAttribute('data-hide'); });
      if (any) group.removeAttribute('data-hide'); else group.setAttribute('data-hide', '');
    });

    $$('.counts button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-rf') === (state.f.result || 'all')));
    });
    var groupSel = $('#f-group');
    var flagSel = $('#f-flag');
    if (groupSel) groupSel.value = state.f.group;
    if (flagSel) flagSel.value = state.f.flag;

    var filtered = Boolean(state.f.group || state.f.flag || (state.f.result && state.f.result !== 'all'));
    var line = $('#fstate');
    if (line) {
      line.textContent = filtered
        ? 'Showing ' + shown + ' of ' + caseEls.length + ' cases, about ' + Math.round(minutes) + ' minutes.'
        : 'Showing all ' + caseEls.length + ' cases.';
    }
    var empty = $('#emptyNote');
    if (empty) empty.hidden = shown !== 0;
  }

  function clearFilters() {
    state.f = { group: '', flag: '', result: 'all' };
    save();
    applyFilters();
  }

  /* ---- the report ---- */
  function oneLine(text) {
    return String(text || '').replace(/\s*\n+\s*/g, ' / ').replace(/\s+/g, ' ').trim();
  }
  function pad(text, width) {
    text = String(text);
    while (text.length < width) text += ' ';
    return text;
  }
  function field(id) {
    var el = document.getElementById(id);
    return el ? oneLine(el.value) : '';
  }

  function buildReport() {
    var c = counts(caseEls);
    var lines = [];
    lines.push('FAX TEST RUN - 695.mycountrymobile.com');
    lines.push('Tester: ' + (field('nb-tester') || '-'));
    lines.push('Date: ' + (field('nb-date') || '-'));
    lines.push('Build tested: ' + (field('nb-build') || '-'));
    lines.push('Report made: ' + new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC');
    lines.push('Totals: ' + c.pass + ' pass, ' + c.fail + ' fail, ' + c.blocked + ' blocked, ' + c.none + ' not run (' + c.all + ' cases)');

    var attention = CASE_INDEX.filter(function (item) {
      var r = resultOf(item.id);
      return r === 'fail' || r === 'blocked';
    });
    if (attention.length) {
      lines.push('');
      lines.push('NEEDS ATTENTION');
      attention.forEach(function (item) {
        lines.push(pad(item.id, 8) + pad(LABEL[resultOf(item.id)].toUpperCase(), 9) + item.t);
        var note = oneLine(state.n[item.id]);
        lines.push(pad('', 17) + (note || '(no note)'));
      });
    }

    lines.push('');
    lines.push('EVERY CASE (id, result, note)');
    CASE_INDEX.forEach(function (item) {
      var note = oneLine(state.n[item.id]);
      lines.push((pad(item.id, 8) + pad(LABEL[resultOf(item.id)].toUpperCase(), 9) + note).replace(/\s+$/, ''));
    });

    var book = [
      ['Price, per month', 'nb-price'], ['One-off fee', 'nb-fee'], ['Most a company may hold', 'nb-max'],
      ['Bought from the Add-ons page', 'nb-purch'], ['On each plan', 'nb-plans'], ['What it brings', 'nb-grants'],
      ['L2', 'nb-l2'], ['L3', 'nb-l3'], ['Balance at the start of MON-02', 'nb-balance'],
    ].filter(function (row) { return field(row[1]); });
    if (book.length) {
      lines.push('');
      lines.push('NOTEBOOK');
      book.forEach(function (row) { lines.push(row[0] + ': ' + field(row[1])); });
    }

    var lowered = LOWERED_BY.some(function (id) { return resultOf(id) !== ''; });
    if (lowered && resultOf(RESTORED_BY) !== 'pass') {
      lines.push('');
      lines.push('WARNING: the allowance was lowered (MON-02) and MON-10 is not a pass. It may still be lowered for every company.');
    }
    return lines.join('\n');
  }

  function showReport() {
    var box = $('#reportText');
    if (box) box.value = buildReport();
    return box;
  }

  function selectReport() {
    var box = showReport();
    if (!box) return;
    box.focus();
    box.select();
  }

  function say(text) {
    var out = $('#copied');
    if (out) out.textContent = text;
  }

  function copyReport(fromTally) {
    var box = showReport();
    var text = box ? box.value : buildReport();
    var fallback = function () {
      if (fromTally && box) box.scrollIntoView({ block: 'center' });
      selectReport();
      say('Could not copy for you. The text is selected: copy it with Ctrl+C or Cmd+C.');
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          say('Copied ' + CASE_INDEX.length + ' cases to the clipboard.');
          flash(fromTally ? $('#copyBtn') : $('#copyBtn2'));
        }, fallback);
        return;
      }
    } catch (e) { /* falls through */ }
    fallback();
  }

  function flash(button) {
    if (!button) return;
    var was = button.textContent;
    button.textContent = 'Copied';
    window.setTimeout(function () { button.textContent = was; }, 1600);
  }

  /* ---- going to a case by its id ---- */
  function reveal(id) {
    var el = byId[id];
    if (!el) return;
    if (el.hasAttribute('data-hide')) clearFilters();
    var group = el.closest('.group');
    var outer = group ? $('details', group) : null;
    if (outer) outer.open = true;
    el.open = true;
  }

  /* ---- wiring ---- */
  probeStorage();
  load();

  caseEls.forEach(function (el) {
    var id = el.getAttribute('data-case');
    $$('input[type="radio"]', el).forEach(function (radio) {
      radio.addEventListener('change', function () {
        if (!radio.checked) return;
        if (radio.value) state.r[id] = radio.value; else delete state.r[id];
        save();
        paintCase(el);
        paintTally();
        showReport();
      });
    });
    var note = document.getElementById('n-' + id);
    if (note) {
      note.addEventListener('input', function () {
        if (note.value) state.n[id] = note.value; else delete state.n[id];
        save();
      });
      note.addEventListener('change', showReport);
    }
    /* A radio or a note inside <summary> would toggle the case; none is, but a
       press on the pill should not either. */
    paintCase(el);
  });

  $$('.nb input, .nb textarea').forEach(function (input) {
    if (typeof state.nb[input.id] === 'string') input.value = state.nb[input.id];
    input.addEventListener('input', function () {
      if (input.value) state.nb[input.id] = input.value; else delete state.nb[input.id];
      save();
    });
    input.addEventListener('change', showReport);
  });

  $$('.checks input').forEach(function (box) {
    box.checked = state.ck[box.id] === true;
    box.addEventListener('change', function () {
      if (box.checked) state.ck[box.id] = true; else delete state.ck[box.id];
      save();
      paintTally();
    });
  });

  $$('.counts button').forEach(function (button) {
    button.addEventListener('click', function () {
      state.f.result = button.getAttribute('data-rf');
      applyFilters();
    });
  });
  var groupSel = $('#f-group');
  if (groupSel) groupSel.addEventListener('change', function () { state.f.group = groupSel.value; save(); applyFilters(); });
  var flagSel = $('#f-flag');
  if (flagSel) flagSel.addEventListener('change', function () { state.f.flag = flagSel.value; save(); applyFilters(); });
  ['#clearBtn', '#emptyClear'].forEach(function (sel) {
    var b = $(sel);
    if (b) b.addEventListener('click', clearFilters);
  });

  var foldBtn = $('#foldBtn');
  if (foldBtn) {
    foldBtn.addEventListener('click', function () {
      var folding = foldBtn.getAttribute('aria-pressed') !== 'true';
      foldBtn.setAttribute('aria-pressed', String(folding));
      foldBtn.textContent = folding ? 'Unfold all' : 'Fold finished';
      caseEls.forEach(function (el) {
        el.open = folding ? resultOf(el.getAttribute('data-case')) === '' : true;
      });
    });
  }

  var resetBtn = $('#resetBtn');
  var confirmBox = $('#resetConfirm');
  if (resetBtn && confirmBox) {
    resetBtn.addEventListener('click', function () {
      confirmBox.hidden = false;
      var no = $('#resetNo');
      if (no) no.focus();
    });
    $('#resetNo').addEventListener('click', function () { confirmBox.hidden = true; resetBtn.focus(); });
    $('#resetYes').addEventListener('click', function () {
      state.r = {};
      state.n = {};
      save();
      caseEls.forEach(function (el) {
        var note = document.getElementById('n-' + el.getAttribute('data-case'));
        if (note) note.value = '';
        paintCase(el);
      });
      paintTally();
      applyFilters();
      showReport();
      confirmBox.hidden = true;
      resetBtn.focus();
    });
  }

  var copyBtn = $('#copyBtn');
  if (copyBtn) copyBtn.addEventListener('click', function () { copyReport(true); });
  var copyBtn2 = $('#copyBtn2');
  if (copyBtn2) copyBtn2.addEventListener('click', function () { copyReport(false); });
  var selectBtn = $('#selectBtn');
  if (selectBtn) selectBtn.addEventListener('click', selectReport);

  $$('[data-goto]').forEach(function (link) {
    link.addEventListener('click', function () { reveal(link.getAttribute('data-goto')); });
  });
  function fromHash() {
    var id = String(window.location.hash || '').replace(/^#/, '');
    if (id && byId[id]) reveal(id);
  }
  window.addEventListener('hashchange', fromHash);

  /* Everything is unfolded for paper, whatever was folded on screen. */
  window.addEventListener('beforeprint', function () {
    $$('details').forEach(function (d) { d.open = true; });
  });

  paintTally();
  applyFilters();
  showReport();
  fromHash();
  var storageNote = $('#storageNote');
  if (storageNote) storageNote.hidden = storageWorks;
})();
