/* A redirect that does not throw away the rest of the URL.
 *
 * `<Navigate to="/somewhere" replace />` sends the browser to exactly that
 * string. Everything after the path goes: `?tab=devices`, `?slot=voicemail`,
 * `#recordings`. Those are not decoration — the account screens read them, and
 * the links that carry them are the old ones in support articles and e-mails,
 * which is precisely the traffic a redirect exists to rescue.
 *
 * So the search and the hash are carried across. `replace` stays, so the old
 * address does not sit in the back button waiting to bounce somebody again.
 */

import { Navigate, useLocation } from 'react-router-dom';

interface LegacyRedirectProps {
  /** The absolute path this old URL now means. No query, no hash. */
  to: string;
}

export const LegacyRedirect = ({ to }: LegacyRedirectProps) => {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: to, search, hash }} replace />;
};

export default LegacyRedirect;
