import CoachingPage from '@/pages/coaching';
import { PageHead } from '../kit/ui';

const CcCoachingPage = () => (
  <div className="ab-page">
    <PageHead title="Coaching" sub="Your teams, who is on a call, and listen, whisper or barge" live />
    <CoachingPage />
  </div>
);

export default CcCoachingPage;
