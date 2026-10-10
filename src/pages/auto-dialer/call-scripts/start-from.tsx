import { FileText } from 'lucide-react';
import { getCallScript } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { STARTING_TEMPLATES, type StartingTemplate } from './starting-templates';
import { dailMethodsArr } from './constants';
import { Modal, Tag } from '../shared/cx';
import './call-scripts.css';

interface StartFromProps {
  open: boolean;
  onClose: () => void;
  /* Called with the script the new one should begin from: name, type,
     description and content. The form opens with these filled in. */
  onPick: (start: {
    name: string;
    dialMethod: string;
    description: string;
    script: any[];
    pages?: any[];
  }) => void;
}

/* Where a new script begins. The four starting points ship with the
   platform; below them, whatever this company has saved as a template. */
const StartFrom = ({ open, onClose, onPick }: StartFromProps) => {
  const { data, isLoading } = useQuery({
    queryKey: ['getCallScript', 'templates'],
    queryFn: () => getCallScript({ page: 1, limit: 100, filters: [{ key: 'isTemplate', value: true }] }),
    enabled: open,
    refetchOnWindowFocus: false,
  });
  const saved: any[] = data?.data?.data?.result?.rows || [];
  const typeLabel = (value: string) => dailMethodsArr.find((d) => d.value === value)?.label || value;

  const pickBuiltIn = (template: StartingTemplate) =>
    onPick({
      name: template.key === 'blank' ? '' : template.name,
      dialMethod: template.dialMethod,
      description: template.key === 'blank' ? '' : template.description,
      script: JSON.parse(JSON.stringify(template.script)),
      ...(template.pages ? { pages: JSON.parse(JSON.stringify(template.pages)) } : {}),
    });
  const pickSaved = (row: any) =>
    onPick({
      name: `${row?.name || 'Script'} copy`,
      dialMethod: row?.dialMethod || 'PREVIEW',
      description: row?.description || '',
      script: JSON.parse(JSON.stringify(row?.script || [])),
      ...(Array.isArray(row?.pages) && row.pages.length
        ? { pages: JSON.parse(JSON.stringify(row.pages)) }
        : {}),
    });

  const card = (key: string, name: string, mode: string, text: string, onClick: () => void) => (
    <button key={key} type="button" className="cx-scr-start" onClick={onClick}>
      <FileText className="cx-i" aria-hidden="true" />
      <span className="cx-scr-start-b">
        <span className="cx-scr-start-h">
          <b>{name}</b>
          <Tag>{mode}</Tag>
        </span>
        <span className="cx-scr-start-t">{text}</span>
      </span>
    </button>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={FileText}
      title="Start a new script from"
      sub="Every starting point already uses details that fill themselves in on each call, like the customer’s name. Change anything you like once it opens."
      width={720}
    >
      <p className="cx-ruleh" style={{ marginTop: 0 }}>
        Built in
      </p>
      <div className="cx-scr-startgrid">
        {STARTING_TEMPLATES.map((t) =>
          card(t.key, t.name, typeLabel(t.dialMethod), t.description, () => pickBuiltIn(t)),
        )}
      </div>

      <p className="cx-ruleh">Your templates</p>
      {isLoading ? (
        <p className="cx-scr-wait">Loading…</p>
      ) : saved.length === 0 ? (
        <p className="cx-scr-wait">None yet. Tick “Save as a template” on any script and it will appear here.</p>
      ) : (
        <div className="cx-scr-startgrid">
          {saved.map((row) =>
            card(String(row._id), row.name, typeLabel(row.dialMethod), row.description || 'No description', () =>
              pickSaved(row),
            ),
          )}
        </div>
      )}
    </Modal>
  );
};

export default StartFrom;
