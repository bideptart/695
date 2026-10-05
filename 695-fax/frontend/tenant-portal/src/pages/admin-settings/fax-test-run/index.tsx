import { useEffect, useMemo, useRef, useState } from 'react';
import { useIsDarkTheme } from '@/hooks/use-is-dark-theme';
import { wrapTestRunPage, testRunAllowedOn, type SiteVersion } from '@/lib/fax-test-run';
import page from './page.generated.html?raw';

/* The fax test run, kept on the site it tests.
 *
 * It is a hand-run plan - some hundred and fifty cases, and the number moves
 * with what is being released - with somewhere to record each result. It used to live only as a page somebody had a link to; a tester
 * working through 695 should find it on 695, behind the same sign-in as the
 * screens it sends them to.
 *
 * The page itself is one self-contained file built by
 * scripts/fax-test-run/build.mjs. It is shown in a frame rather than
 * re-written as components: it has its own layout, type and colours, and a
 * frame keeps both sets of styles from reaching into each other. The frame is
 * the same origin on purpose - that is what lets the page keep the tester's
 * results in this browser between visits. Everything in it is ours: no script
 * is loaded from anywhere.
 *
 * Who sees it: an administrator (the route's guard), and only where the site
 * says it is not production. A plan that says "pay with a real card" and
 * "lower the allowance for everybody" has no business on a customer-facing
 * production site, so a production build answers that it is not kept there.
 */
const FaxTestRun = () => {
  const dark = useIsDarkTheme();
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(640);
  /* undefined: not known yet. null: the site did not say (a developer's
     machine has no version.json), which is not production. */
  const [version, setVersion] = useState<SiteVersion | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    fetch('/version.json', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => { if (alive) setVersion(body && typeof body === 'object' ? body : null); })
      .catch(() => { if (alive) setVersion(null); });
    return () => { alive = false; };
  }, []);

  /* The frame takes what is left of the window below wherever it starts, so
     the page's own sticky tally stays in view while the cases scroll. */
  useEffect(() => {
    const fit = () => {
      const top = frame.current?.getBoundingClientRect().top ?? 0;
      setHeight(Math.max(360, Math.floor(window.innerHeight - top - 12)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [version]);

  const doc = useMemo(() => wrapTestRunPage(page, dark ? 'dark' : 'light'), [dark]);

  if (version === undefined) {
    return <p className="p-6 text-sm text-gray-600" data-testid="fax-test-run-loading">Opening the fax test run…</p>;
  }

  if (!testRunAllowedOn(version)) {
    return (
      <div className="p-6" data-testid="fax-test-run-not-here">
        <h1 className="text-lg font-bold text-gray-900">Fax test run</h1>
        <p className="mt-2 max-w-prose text-sm text-gray-700">
          The fax test run is not kept on the production site. It asks for real payments and
          changes settings every company shares, so it lives on the staging site only.
        </p>
      </div>
    );
  }

  return (
    <iframe
      ref={frame}
      title="695 Fax Test Run"
      data-testid="fax-test-run-frame"
      srcDoc={doc}
      /* Scripts and same-origin: the page is ours and keeps its results in
         this browser. Links to the portal and the back office open in a new
         tab. No forms leave it, no downloads, nothing at the top level. */
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      style={{ display: 'block', width: '100%', height, border: 0 }}
    />
  );
};

export default FaxTestRun;
