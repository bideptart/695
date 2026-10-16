import AiWallboard from '@/pages/dashboard/ai-wallboard';
import { PageHead } from '../kit/ui';

/* The live AI board: calls and chats in progress, sentiment, hand-overs. */
const AiLivePage = () => (
  <div className="ab-page">
    <PageHead title="AI conversations" live sub="Live AI calls and chats, at-risk ones first." />
    <AiWallboard />
  </div>
);

export default AiLivePage;
