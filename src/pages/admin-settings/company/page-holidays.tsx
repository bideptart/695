/* Declaring the dates and putting them on lines are two halves of one job, so
   they sit together rather than in separate sections. The list saves with the
   header's Save settings; copying onto lines is its own action and runs as
   soon as it is asked for. */
import { useState } from 'react';

import CompanyHolidays from './company-holidays';
import CompanyHolidayApply from './company-holiday-apply';
import { CrBanner } from './rules-kit';

const CompanyHolidaysPage = () => {
  /* The copy-to-lines run reads the SAVED list, so it says so while the list
     on screen holds edits. */
  const [listDirty, setListDirty] = useState(false);

  return (
    <div className="cr-stack">
      <CrBanner tone="info" compact title="Judged in the company time zone">
        On a holiday the company is treated as closed. Holidays use the time zone set in Phone
        rules.
      </CrBanner>
      <CompanyHolidays onDirtyChange={setListDirty} />
      <CompanyHolidayApply listDirty={listDirty} />
    </div>
  );
};

export default CompanyHolidaysPage;
