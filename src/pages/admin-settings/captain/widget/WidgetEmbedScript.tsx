// Website footer script for the widget builder's Code tab.

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy } from 'lucide-react';
import { CAPTAIN_API_BASE, captainFetch } from '@/lib/captain-api';
import { buildEmbedSnippet, type EmbedInbox } from './helpers/embed-snippet';

type Inbox = EmbedInbox & { id: string | number; name?: string; channel_type?: string };

export default function WidgetEmbedScript() {
  const navigate = useNavigate();
  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await captainFetch(`${CAPTAIN_API_BASE}/inboxes`);
        const json = res.ok ? await res.json() : null;
        const rows: Inbox[] = (json?.data || []).filter(
          (i: Inbox) => !i.channel_type || i.channel_type === 'website',
        );
        setInboxes(rows);
        if (rows.length) setSelectedId(String(rows[0].id));
      } catch {
        setInboxes([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const inbox = inboxes.find((i) => String(i.id) === selectedId) || null;
  const snippet = useMemo(
    () => (inbox ? buildEmbedSnippet(inbox, window.location.origin) : ''),
    [inbox],
  );

  const copy = async () => {
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (loading) return <p className="text-sm text-gray-500 dark:text-muted-foreground">Loading inboxes…</p>;

  if (!inboxes.length) {
    return (
      <div className="rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card p-4 text-sm text-gray-600 dark:text-muted-foreground">
        No website inbox yet. Create one to get the script for your site.
        <button
          type="button"
          className="ml-2 font-medium text-primary hover:underline"
          onClick={() => navigate('/admin-settings/captain/inboxes')}
        >
          Go to Inboxes
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-gray-600 dark:text-muted-foreground" htmlFor="embed-inbox">
          Website inbox
        </label>
        <select
          id="embed-inbox"
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="h-9 rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 text-sm text-gray-900 dark:text-foreground outline-none"
        >
          {inboxes.map((i) => (
            <option key={i.id} value={String(i.id)}>
              {i.name || `Inbox ${i.id}`}
            </option>
          ))}
        </select>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card">
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-border px-4 py-2">
          <span className="text-xs font-medium uppercase tracking-wide text-gray-400 dark:text-muted-foreground">
            HTML · paste before &lt;/body&gt;
          </span>
          <button
            type="button"
            className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-muted-foreground hover:text-gray-900 dark:hover:text-foreground"
            onClick={copy}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="min-h-[240px] flex-1 overflow-auto px-4 py-3 font-mono text-[13px] leading-[1.5] text-gray-900 dark:text-foreground">
          {snippet}
        </pre>
      </div>

      <p className="text-xs text-gray-500 dark:text-muted-foreground">
        This adds the chat bubble to your site. The widget shows inside that chat once it is saved and added to an
        Action on the inbox's assistant.
      </p>
    </div>
  );
}
