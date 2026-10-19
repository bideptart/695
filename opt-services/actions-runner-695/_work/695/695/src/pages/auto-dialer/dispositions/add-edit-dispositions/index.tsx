import { FC, useEffect } from 'react';
import { Tag as TagIcon } from 'lucide-react';
import * as yup from 'yup';
import { requiredString } from '@/lib/schema';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import { getDispositions, upsertDispositions } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
/* Also opened from the call-queue form and the campaign form, so the dialog
   brings its own styles. */
import { Btn, Modal } from '../../shared/cx';
import '../../shared/cx.css';
import '../outcomes.css';

const DispositionSchema = yup.object().shape({
  name: requiredString('Name', 2, 50),
  description: requiredString('Description', 2, 500),
});

interface DispositionProps {
  modalState: boolean;
  setModalState: (state: boolean) => void;
  editdata?: any;
}
const DispositionModal: FC<DispositionProps> = ({ modalState, setModalState, editdata }) => {
  const queryClient: any = useQueryClient();
  const {
    handleSubmit,
    register,
    setValue,
    formState: { errors },
  } = useForm<any>({
    defaultValues: {
      name: '',
      description: '',
      /* What picking this outcome DOES. Until 21 Sep 2026 a disposition was a
         name and nothing more: "do not call again" was stored and ignored. */
      endsLead: false,
      addsToDnc: false,
      schedulesCallback: false,
      stopNumber: false,
      rightParty: false,
      noteRequired: false,
      countsAs: 'NEUTRAL',
      retryPeriod: '',
      retryUnit: 'hr',
    },
    resolver: yupResolver(DispositionSchema),
    mode: 'onChange',
  });

  /* Existing outcomes, for the "Belongs to" choice. Only top-level ones
     (no parent of their own) may be parents, and never the one being edited. */
  const { data: existingDispositions = [] } = useQuery({
    queryKey: ['getDispositionsList', 'for-parent-choice'],
    queryFn: () =>
      getDispositions({ page: 1, limit: 200, filters: [], search: '', sort: { key: 'createdAt', desc: true } }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
  });
  const parentOptions = (existingDispositions as any[]).filter(
    (row) => !row?.disposition?.parent && String(row?._id) !== String(editdata?._id || ''),
  );

  /* The rules (and a parent) are kept once the campaign service update is
     installed (MCM_CAMPAIGN_RULES_V1). Before it, the server refuses every key
     it does not know with a 422 "... is not allowed" - and with it the whole
     outcome. Then the name and description are saved alone, and the person
     is told the rules are waiting for the update (found 19 Oct 2026). */
  const saveOutcome = async (payload: any): Promise<{ rulesKept: boolean }> => {
    try {
      await upsertDispositions(payload, { hideToastOnError: true });
      return { rulesKept: true };
    } catch (error: any) {
      const message = String(error?.response?.data?.error?.message || error?.response?.data?.message || '');
      if (error?.response?.status !== 422 || !/not allowed/i.test(message)) {
        handleAlert({ text: message || 'The outcome could not be saved. Try again.', type: 'error' });
        throw error;
      }
      await upsertDispositions({
        dispositionType: payload.dispositionType,
        disposition: { name: payload.disposition?.name, description: payload.disposition?.description },
        ...(payload.uuid ? { uuid: payload.uuid } : {}),
      });
      return { rulesKept: false };
    }
  };
  const { mutate: mutateUpsertDisposition, isPending: isPendingAddDisposition } = useMutation({
    mutationFn: saveOutcome,
    onSuccess: ({ rulesKept }) => {
      handleAlert(
        rulesKept
          ? { text: editdata ? 'Outcome saved.' : 'Outcome added.', type: 'success' }
          : {
              text: 'Outcome saved by name. Its rules and "Belongs to" are kept once the campaign service update is installed.',
              type: 'warning',
            },
      );
      queryClient.invalidateQueries(['getDispositionsList'], { exact: true });
      setModalState(false);
    },
  });

  const onSubmit = (data: any) => {
    const payload = {
      dispositionType: 'AGENT',
      disposition: {
        name: data?.name,
        description: data?.description,
        /* Two-level outcomes: a sub-disposition names the one it belongs to.
           Empty means it is a top-level outcome in its own right. */
        parent: data?.parent || null,
      },
      outcome: {
        endsLead: Boolean(data?.endsLead),
        addsToDnc: Boolean(data?.addsToDnc),
        schedulesCallback: Boolean(data?.schedulesCallback),
        stopNumber: Boolean(data?.stopNumber),
        rightParty: Boolean(data?.rightParty),
        noteRequired: Boolean(data?.noteRequired),
        countsAs: ['SUCCESS', 'NEUTRAL', 'FAILURE'].includes(String(data?.countsAs)) ? data.countsAs : 'NEUTRAL',
        /* Blank = follow the campaign's own retry rules. */
        retryAfter:
          Number(data?.retryPeriod) > 0
            ? { period: Math.floor(Number(data.retryPeriod)), unit: data?.retryUnit || 'hr' }
            : null,
      },
      ...(editdata && { uuid: editdata?._id }),
    };

    mutateUpsertDisposition(payload);
  };

  useEffect(() => {
    setValue('description', editdata?.disposition?.description);
      setValue('parent', editdata?.disposition?.parent || '');
      /* Older outcomes carry no `outcome` block at all: both read as off. */
      setValue('endsLead', Boolean(editdata?.outcome?.endsLead));
      setValue('addsToDnc', Boolean(editdata?.outcome?.addsToDnc));
      setValue('schedulesCallback', Boolean(editdata?.outcome?.schedulesCallback));
      setValue('retryPeriod', editdata?.outcome?.retryAfter?.period ? String(editdata.outcome.retryAfter.period) : '');
      /* The server answers MIN/HOUR/DAY; the select holds min/hr/day. */
      setValue(
        'retryUnit',
        ({ MIN: 'min', HOUR: 'hr', DAY: 'day' } as Record<string, string>)[
          String(editdata?.outcome?.retryAfter?.unit || '').toUpperCase()
        ] ||
          editdata?.outcome?.retryAfter?.unit ||
          'hr',
      );
      setValue('stopNumber', Boolean(editdata?.outcome?.stopNumber));
      setValue('rightParty', Boolean(editdata?.outcome?.rightParty));
      setValue('noteRequired', Boolean(editdata?.outcome?.noteRequired));
      setValue('countsAs', String(editdata?.outcome?.countsAs || 'NEUTRAL').toUpperCase());
    setValue('name', editdata?.disposition?.name);

    return () => {};
  }, []);

  const close = () => setModalState(false);
  const descError = (errors?.description as any)?.message as string | undefined;
  const nameError = (errors?.name as any)?.message as string | undefined;

  return (
    <Modal
      open={modalState}
      onClose={close}
      icon={TagIcon}
      title={editdata ? 'Edit outcome' : 'New outcome'}
      sub="What an agent picks at the end of a call, and what it does."
      width={560}
      foot={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn tone="primary" disabled={isPendingAddDisposition} onClick={handleSubmit(onSubmit)}>
            {isPendingAddDisposition ? 'Saving…' : editdata ? 'Save outcome' : 'Add outcome'}
          </Btn>
        </>
      }
    >
      <form className="cx-out-form" onSubmit={handleSubmit(onSubmit)}>
        <label className="cx-out-field">
          <span>Name</span>
          <input className="cx-inp" type="text" placeholder="Enter name" maxLength={50} {...register('name')} />
          {nameError ? <em className="cx-out-err">{nameError}</em> : null}
        </label>
        {/* Two-level outcomes: "Not interested > Price" reads better in a
            report than forty flat labels. Only top-level outcomes are
            offered as a parent, and an outcome can never sit under itself. */}
        <label className="cx-out-field">
          <span>Belongs to (optional)</span>
          <select className="cx-inp" {...register('parent')}>
            <option value="">— top-level outcome —</option>
            {parentOptions.map((row: any) => (
              <option key={row._id} value={row._id}>
                {row?.disposition?.name}
              </option>
            ))}
          </select>
        </label>
        <label className="cx-out-field">
          <span>Description</span>
          <textarea
            rows={3}
            className="cx-inp"
            placeholder="Enter description"
            maxLength={501}
            {...register('description')}
          />
          {descError ? <em className="cx-out-err">{descError}</em> : null}
        </label>
        {/* The consequences. Each is off unless the admin turns it on, so
            nothing changes for an outcome created before this existed. */}
        <div className="cx-out-conseq">
          <p className="cx-ruleh">When an agent picks this outcome</p>
          <label className="cx-out-check">
            <input type="checkbox" {...register('endsLead')} />
            <span>
              <b>Finish with this person.</b> No more attempts on this campaign.
            </span>
          </label>
          <label className="cx-out-check">
            <input type="checkbox" {...register('stopNumber')} />
            <span>
              <b>Stop calling this number.</b> The number the agent reached is not dialled again on this campaign.
            </span>
          </label>
          <label className="cx-out-check">
            <input type="checkbox" {...register('addsToDnc')} />
            <span>
              <b>Add the number to the do-not-call list.</b> Picking this outcome makes "do not call again" true.
            </span>
          </label>
          <label className="cx-out-check">
            <input type="checkbox" {...register('schedulesCallback')} />
            <span>
              <b>A callback is owed.</b> The agent is asked when to ring back.
            </span>
          </label>
          <label className="cx-out-check">
            <input type="checkbox" {...register('noteRequired')} />
            <span>
              <b>A note is required.</b> The wrap-up cannot be saved without one.
            </span>
          </label>
          <label className="cx-out-check">
            <input type="checkbox" {...register('rightParty')} />
            <span>
              <b>The right person was reached.</b> Counted as a right-party contact in reports.
            </span>
          </label>
          <label className="cx-out-field">
            <span>Counts as</span>
            <select className="cx-inp" {...register('countsAs')}>
              <option value="SUCCESS">Success</option>
              <option value="NEUTRAL">Neutral</option>
              <option value="FAILURE">Failure</option>
            </select>
          </label>
          <div className="cx-out-retry">
            <b>Try again after</b>
            <input
              type="number"
              min={1}
              max={10000}
              placeholder="Not set"
              className="cx-inp"
              aria-label="Try again after"
              {...register('retryPeriod')}
            />
            <select className="cx-inp" aria-label="Unit" {...register('retryUnit')}>
              <option value="min">minutes</option>
              <option value="hr">hours</option>
              <option value="day">days</option>
            </select>
            <span className="cx-out-note">
              Leave it empty to follow the campaign's own retry rules. Ignored when the outcome finishes with the
              person.
            </span>
          </div>
        </div>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};

export default DispositionModal;
