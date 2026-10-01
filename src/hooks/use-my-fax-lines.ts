import { useQuery } from '@tanstack/react-query';
import { getFaxAssignedDidNumbers } from '@/services/api';
import { withoutFaxLines } from '@/lib/number-labels';

/* The fax lines assigned to the signed-in person.
 *
 * A fax line belongs to one person, and having one is what lets that person
 * fax. So whether somebody can use fax is answered by asking for their lines,
 * not by a tick-box in their role - which is how a line could be added for a
 * person who then had no Fax tab to use it from.
 *
 * One query key, shared by the navigation rail and the Inbox, so the question
 * is asked once per page load however many places read the answer.
 */
export const MY_FAX_LINES_PAYLOAD = { page: 1, limit: 200 };
const NO_LINES: any[] = [];

export const readFaxLines = (response: any): any[] => {
  const result = response?.data?.data?.result;
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.rows)) return result.rows;
  if (Array.isArray(result?.data)) return result.data;
  return NO_LINES;
};

/* A person's numbers without their fax lines - the rule and its reasons are in
   lib/number-labels.ts, where it is tested. Re-exported here because it is
   used with the lines this hook fetches. */
export { withoutFaxLines };

export const useMyFaxLines = () => {
  const { data = NO_LINES, isLoading } = useQuery({
    queryKey: ['faxAssignedDidNumbers', MY_FAX_LINES_PAYLOAD],
    queryFn: () => getFaxAssignedDidNumbers(MY_FAX_LINES_PAYLOAD),
    select: readFaxLines,
    /* Asked on every page through the rail; a line does not appear or vanish
       from one minute to the next, and a purchase invalidates this key. */
    staleTime: 60_000,
    retry: false,
  });
  return { faxLines: data, hasFaxLine: data.length > 0, isLoading };
};
