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

  const { mutate: mutateUpsertDisposition, isPending: isPendingAddDisposition } = useMutation({
    mutationFn: upsertDispositions,
    onSuccess: () => {
      handleAlert({ text: editdata ? 'Outcome saved.' : 'Outcome added.', type: 'success' });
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
      setValue('retryUnit', editdata?.outcome?.retryAfter?.unit || 'hr');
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
              <b>Finish with this person.</b> No more attempts, in this campaign or any other.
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
