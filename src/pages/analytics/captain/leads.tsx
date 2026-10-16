import Submissions from '@/pages/admin-settings/captain/submissions';
import { PageHead } from '../kit/ui';

/* Every lead and form a visitor has submitted through an assistant. */
const AiLeadsPage = () => (
  <div className="ab-page">
    <PageHead title="Leads & forms" sub="Callback requests, quotes and appointments collected by your assistants." />
    <Submissions embedded />
  </div>
);

export default AiLeadsPage;
