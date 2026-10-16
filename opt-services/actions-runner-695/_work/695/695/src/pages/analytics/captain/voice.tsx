import VoiceCalls from '@/pages/admin-settings/captain/voice-calls';
import { PageHead } from '../kit/ui';

/* Calls answered by Captain, line by line. Connecting or disconnecting a
   number stays in Settings; this page only reads. */
const AiVoicePage = () => (
  <div className="ab-page">
    <PageHead title="Voice AI calls" sub="Calls answered by AI and what happened next. Pick a line to see its calls." />
    <VoiceCalls analytics />
  </div>
);

export default AiVoicePage;
