import { useState } from 'react';
import AiQualityReport from '@/pages/performance/reports/ai-quality-report';
import SpeechTextTab from '@/pages/performance/speech-text-tab';
import ScriptAnswersReportScreen from '@/pages/performance/reports/script-answers-report';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { FilterBar, PageHead, TabBar } from '../kit/ui';
import { useAnalyticsRange, useTab } from '../kit/range';
import { TopicsReport } from './quality-topics';

const SCORECARDS = [
  { id: 'ai-sentiment-csat', label: 'Sentiment and predicted CSAT' },
  { id: 'ai-escalation-risk', label: 'Escalation risk' },
  { id: 'ai-policy-consistency', label: 'Policy and consistency' },
];

const TABS = ['scorecard', 'topics', 'scripts'] as const;

const CcQualityPage = () => {
  const { isAgent } = useAnalyticsAccess();
  const caps = useAnalyticsCapabilities();
  const range = useAnalyticsRange();
  const [scorecard, setScorecard] = useState(SCORECARDS[0].id);
  const hasScripts = caps.has('script-answers-report');
  const [tab, setTab] = useTab(TABS, 'scorecard');
  /* The script report's endpoint is not installed everywhere yet. */
  const active = tab === 'scripts' && !hasScripts ? 'scorecard' : tab;

  const tabs = [
    { key: 'scorecard' as const, label: isAgent ? 'My scorecard' : 'Scorecard' },
    { key: 'topics' as const, label: 'Topics' },
    ...(hasScripts ? [{ key: 'scripts' as const, label: 'Script answers' }] : []),
  ];

  return (
    <div className="ab-page">
      <PageHead saveView
        title={isAgent ? 'My scorecard' : 'Quality'}
        sub="AI scores for calls, what callers talk about, and script answers"
      />
      <FilterBar
        interval={false}
        extra={
          active === 'scorecard' ? (
            <label className="ab-fld">
              <span>Score</span>
              <select value={scorecard} onChange={(e) => setScorecard(e.target.value)}>
                {SCORECARDS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null
        }
      />
      <TabBar tabs={tabs} value={active} onChange={setTab} />
      {active === 'scorecard' ? (
        <AiQualityReport selectedRange={range.value} reportId={scorecard} />
      ) : null}
      {active === 'topics' ? (
        <>
          <TopicsReport />
          <SpeechTextTab />
        </>
      ) : null}
      {active === 'scripts' ? <ScriptAnswersReportScreen selectedRange={range.value} /> : null}
    </div>
  );
};

export default CcQualityPage;
