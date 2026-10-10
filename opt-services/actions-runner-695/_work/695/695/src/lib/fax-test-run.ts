/* The two decisions behind the fax test run's page in the portal
 * (src/pages/admin-settings/fax-test-run), kept apart from the screen so they
 * can be tested without one.
 */

/** What /version.json says about the site being looked at. */
export interface SiteVersion {
  commit?: string;
  branch?: string;
  environment?: string;
}

/* Where the test run may be shown.
 *
 * Everywhere except production. The plan tells its reader to pay with a real
 * card and to lower a setting every company shares; that belongs on the site
 * where releases are proven, not the one customers live on. A site that does
 * not say what it is (a developer's machine, a preview) is not production.
 * Only the word "production" closes it, compared without regard to case or
 * stray spaces, so a typo in a deploy file cannot open it by accident on a
 * site that says it is production in any reasonable spelling.
 */
export const testRunAllowedOn = (version: SiteVersion | null | undefined): boolean => {
  const environment = String(version?.environment ?? '').trim().toLowerCase();
  return environment !== 'production' && environment !== 'prod' && environment !== 'main';
};

/* The built page is a fragment - a title, a style block, the content and a
 * script - because it is also published as it stands elsewhere, where the
 * surrounding document is supplied. Here we supply it.
 *
 * `theme` is written onto the root element, which is what the page's own
 * colour tokens look at first, so it follows the portal's light/dark switch
 * rather than the operating system's setting.
 */
export const wrapTestRunPage = (fragment: string, theme: 'light' | 'dark'): string =>
  [
    '<!doctype html>',
    `<html lang="en" data-theme="${theme === 'dark' ? 'dark' : 'light'}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex, nofollow">',
    '<meta name="referrer" content="no-referrer">',
    '<style>html{color-scheme:light}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}[hidden]{display:none!important}</style>',
    '</head>',
    '<body>',
    fragment,
    '</body>',
    '</html>',
  ].join('\n');
