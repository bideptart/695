import { forwardActionType, getUserList } from '@/services/api';
import { useQueries, useQuery } from '@tanstack/react-query';
import { PEOPLE_MAX_PAGES, fetchAllPages } from '@/lib/fetch-all-pages';
import { mergePeopleByExtension } from '@/lib/forwarding-people';
import { useFormContext } from 'react-hook-form';
import { FC } from 'react';
import Hours from './hours';
import GeoRoutes from '../geo-routes';
import { useUser } from '@/hooks/use-user';

const FORWARD_TYPES = ['EXTENSION', 'DEPARTMENT', 'IVR', 'QUEUE'];

interface ICallHandlingProps {
  isUser: boolean;
  features: any;
  callHandlingTabAction: string;
  handleCallHandlingTabChange: (state: string) => void;
}

const CallHandling: FC<ICallHandlingProps> = ({ isUser = false, features = null }) => {
  const { watch } = useFormContext();
  const { user } = useUser();
  const { user_info } = user;
  const SITE_UUID = watch('did_info')?.site?.value;
  const queries = useQueries({
    queries: FORWARD_TYPES.map((type) => ({
      queryKey: [`forwardActionType-call-forwarding-${type}`, SITE_UUID, type],
      queryFn: () =>
        forwardActionType({
          page: 1,
          limit: 1000,
          filters: [],
          search: '',
          site_uuid: SITE_UUID || user_info?.site_uuid,
          type,
        }),
      enabled: !!SITE_UUID || !!user_info?.site_uuid,
      select: (data: any) => data?.data?.data?.result?.rows || [],
    })),
  });

  /* Everybody at the company, for "Send to Voicemail" and "Forward to
     Extension". The list above holds only the people at the number's own
     location, so a colleague added at another office never appeared, and a
     number with no location set offered nobody at all ("No options"). The
     people list is the company-scoped one the People page reads; without the
     permission for it the location's own list is still offered. */
  const { data: companyPeople = [] } = useQuery({
    queryKey: ['forwardingCompanyPeople'],
    queryFn: () =>
      fetchAllPages((payload: any) => getUserList(payload, { hideToastOnError: true }), {}, {
        maxPages: PEOPLE_MAX_PAGES,
      }),
    staleTime: 60_000,
    retry: false,
  });

  const forwardActionTypeData: any[] = queries?.map((query) => query.data as any);
  forwardActionTypeData[0] = mergePeopleByExtension(forwardActionTypeData[0], companyPeople);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 mt-2">
        <div className="h-[calc(100vh_-_16.2rem)] overflow-auto template-forwarding-call-handling-scroll">
          {
            <Hours
              {...{ type: 'businessHours', isUser, result: forwardActionTypeData, features }}
            />
          }
          {/* Numbers only: a person's own forwarding has no caller-location rules. */}
          {!isUser && <GeoRoutes />}
        </div>
      </div>
    </div>
  );
};

export default CallHandling;
