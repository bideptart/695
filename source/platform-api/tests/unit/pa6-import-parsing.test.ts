import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mapHeader, parseLine, splitCsvLine } from '../../src/modules/ratecards/import';
import { prefixCandidates } from '../../src/modules/ratecards/service';

describe('reading a rate file, line by line (pack B7)', () => {
  it('splits a plain line', () => {
    assert.deepEqual(splitCsvLine('1,USA,0.0050'), ['1', 'USA', '0.0050']);
  });

  it('keeps a comma inside quotes', () => {
    assert.deepEqual(splitCsvLine('44,"United Kingdom, mobile",0.5670'), [
      '44',
      'United Kingdom, mobile',
      '0.5670',
    ]);
  });

  it('understands a doubled quote', () => {
    assert.deepEqual(splitCsvLine('1,"He said ""hi""",0.01'), ['1', 'He said "hi"', '0.01']);
  });

  it('maps the header however it is spelled', () => {
    assert.deepEqual(mapHeader(['prefix', 'destination', 'rate']), {
      dialprefix: 0,
      destination: 1,
      rate: 2,
    });
    assert.deepEqual(mapHeader(['Dial Prefix', 'Country', 'Price']), {
      dialprefix: 0,
      destination: 1,
      rate: 2,
    });
  });

  const columns = { dialprefix: 0, destination: 1, rate: 2 };

  it('reads a good line', () => {
    const row = parseLine(['91', 'India', '0.0200'], columns, 2);
    assert.equal(row.is_valid, true);
    assert.equal(row.dialprefix, '91');
    assert.equal(row.rate_micros, 20_000);
    assert.equal(row.error, null);
  });

  it('refuses a line and says why, rather than dropping it', () => {
    const cases: [string[], string][] = [
      [['', 'Nowhere', '0.01'], 'no dial prefix in this line'],
      [['44a', 'Bad', '0.01'], 'is not one to thirty-two digits'],
      [['44', 'UK', ''], 'no rate in this line'],
      [['44', 'UK', 'free'], 'is not a decimal amount'],
      [['44', 'UK', '-0.01'], 'a negative rate'],
      [['44', 'UK', '0.00000012'], 'Micros hold six'],
    ];
    for (const [fields, expected] of cases) {
      const row = parseLine(fields, columns, 3);
      assert.equal(row.is_valid, false, `${fields.join(',')} should be refused`);
      assert.ok(
        (row.error ?? '').includes(expected),
        `"${row.error ?? ''}" should mention "${expected}"`,
      );
    }
  });

  // Control: the refusals above are not the parser refusing everything.
  it('control: a good line beside the bad ones is still accepted', () => {
    assert.equal(parseLine(['1', 'USA', '0.0050'], columns, 9).is_valid, true);
  });
});

describe('longest prefix match', () => {
  it('offers every prefix, longest first', () => {
    assert.deepEqual(prefixCandidates('1204'), ['1204', '120', '12', '1']);
  });

  it('ignores punctuation in a dialled number', () => {
    assert.deepEqual(prefixCandidates('+1 204'), ['1204', '120', '12', '1']);
  });

  it('has nothing to offer for a number with no digits', () => {
    assert.deepEqual(prefixCandidates('abc'), []);
  });
});
