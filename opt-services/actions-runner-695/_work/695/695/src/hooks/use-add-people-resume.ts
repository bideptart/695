/* Back from adding credits or a card: opens Add people again with what was typed.
   Every screen that hosts Add people calls this with the thing that opens it. */

import { useEffect, useState } from 'react';

import type { AddPeopleDraft } from '@/lib/add-people-draft';
import { takeResume } from '@/lib/return-after-payment';
import { handleAlert } from '@/lib/utils';

export const useAddPeopleResume = (open: () => void): AddPeopleDraft | null => {
  const [draft, setDraft] = useState<AddPeopleDraft | null>(null);
  useEffect(() => {
    const back = takeResume('add-people');
    if (!back) return;
    setDraft(back.payload as AddPeopleDraft);
    open();
    handleAlert({ text: 'Payment set up. Carry on adding your people.', type: 'success' });
     
  }, []);
  return draft;
};
