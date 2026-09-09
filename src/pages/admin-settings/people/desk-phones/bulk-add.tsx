/* Add many desk phones at once: paste rows or choose a CSV. One line per
   phone. The server saves every clean row and reports each bad one with its
   line number, so one typo never blocks the rest of the delivery. */

import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import {
  bulkAddDeskPhones,
  describeError,
  DESK_PHONES_QUERY_KEY,
  TEMPLATE_CSV,
  type BulkOutcome,
} from './desk-phones-api';

const PLACEHOLDER =
  'mac_address,vendor,model,serial_number,owner,label\n' +
  '805ec0a1b2c3,yealink,T46U,,alice@example.com,Alice desk\n' +
  '0004f2aa11bb,poly,VVX450,,1042,Reception';

const BulkAdd = ({ onDone }: { onDone: () => void }) => {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<{ message: string; outcome: BulkOutcome } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { mutate, isPending } = useMutation({
    mutationFn: bulkAddDeskPhones,
    onSuccess: (result) => {
      setOutcome(result);
      setError('');
      if (result.outcome.added.length) {
        handleAlert({ text: result.message || `${result.outcome.added.length} added.`, type: 'success' });
        queryClient.invalidateQueries({ queryKey: DESK_PHONES_QUERY_KEY });
      }
    },
    onError: (err: any) => {
      setOutcome(null);
      setError(describeError(err, 'Could not add these phones.'));
    },
  });

  const readFile = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setText(String(reader.result ?? ''));
    reader.onerror = () => setError('Could not read that file.');
    reader.readAsText(file);
  };

  const downloadTemplate = () => {
    const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'desk-phones-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const lineCount = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#')).length;

  return (
    <div className="flex flex-col gap-4 p-4">
      <p className="text-sm text-gray-600">
        One phone per line, columns in this order: MAC address, vendor (yealink or poly), model,
        serial number, owner (email or extension), label. A header row is fine. Owner can be left
        blank for a room phone.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn" onClick={downloadTemplate}>
          Download template
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          Choose CSV file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          className="hidden"
          onChange={(e) => readFile(e.target.files?.[0])}
        />
        {fileName ? <span className="text-xs text-gray-500">{fileName}</span> : null}
      </div>

      <textarea
        className="min-h-[220px] w-full rounded-lg border border-gray-200 p-3 font-mono text-xs"
        placeholder={PLACEHOLDER}
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
      />

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {error}
        </div>
      ) : null}

      {outcome ? (
        <div className="flex flex-col gap-2 rounded-lg border border-gray-200 p-3 text-sm">
          <div className="font-medium">
            {outcome.outcome.added.length} added
            {outcome.outcome.rejected.length ? `, ${outcome.outcome.rejected.length} not added` : ''}
            {' '}of {outcome.outcome.total_rows} rows.
          </div>
          {outcome.outcome.rejected.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-gray-500">
                    <th className="py-1 pr-3">Line</th>
                    <th className="py-1 pr-3">Field</th>
                    <th className="py-1">What to fix</th>
                  </tr>
                </thead>
                <tbody>
                  {outcome.outcome.rejected.map((p, i) => (
                    <tr key={`${p.row}-${p.field}-${i}`} className="border-t border-gray-100">
                      <td className="py-1 pr-3 tabular-nums">{p.row}</td>
                      <td className="py-1 pr-3 font-mono">{p.field}</td>
                      <td className="py-1">{p.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2 pt-2">
        <span className="text-xs text-gray-500">{lineCount ? `${lineCount} line${lineCount === 1 ? '' : 's'}` : ''}</span>
        <div className="flex gap-2">
          <button type="button" className="btn" onClick={onDone} disabled={isPending}>
            {outcome ? 'Close' : 'Cancel'}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={isPending || !text.trim()}
            onClick={() => mutate(text)}
          >
            {isPending ? 'Adding…' : 'Add phones'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default BulkAdd;
