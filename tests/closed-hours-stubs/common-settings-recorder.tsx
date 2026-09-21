/* Stands where @/components/common-settings stands in the queue and department
   editors, so the test reads the `closedHoursOwnedElsewhere` the REAL editor
   passes rather than re-deriving it - and then renders the REAL opening-hours
   dialog with it, open.

   The dialog only asks the closed-hours question on a weekly schedule: a line
   that is open 24 hours is never shut, so there is nothing to ask. The form
   here is therefore seeded weekly, which is the state the question exists in. */
import { FormProvider, useForm } from 'react-hook-form';

import BussinessHoursModal from '@/components/custom/bussiness-hours-dialog';
import { OPERATIONAL_HOURS } from '@/components/common-settings/constants';

export const WEEKLY_HOURS = { ...OPERATIONAL_HOURS, type: 'weekly' };

export const seen: any[] = [];
export const clearSeen = () => {
  seen.length = 0;
};

export const HoursDialog = ({ closedHoursOwnedElsewhere }: { closedHoursOwnedElsewhere?: boolean }) => {
  const form = useForm<any>({
    defaultValues: { settings: { operational_hours: WEEKLY_HOURS } },
  });
  return (
    <FormProvider {...form}>
      <BussinessHoursModal
        modalState
        setModalState={() => {}}
        setError={() => {}}
        data={{ settings: { operational_hours: WEEKLY_HOURS } }}
        closedHoursOwnedElsewhere={closedHoursOwnedElsewhere}
      />
    </FormProvider>
  );
};

const CommonSettingPermission = (props: any) => {
  seen.push(props);
  return <HoursDialog closedHoursOwnedElsewhere={props.closedHoursOwnedElsewhere} />;
};

export default CommonSettingPermission;
