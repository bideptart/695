import { FC } from 'react';
import { Plus } from 'lucide-react';
import * as yup from 'yup';
import { requiredString } from '@/lib/schema';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import { addDncWithDetails } from '@/lib/dnc-add';
import PhoneInput from 'react-phone-input-2';
import { Btn, Modal } from '../shared/cx';
import './dnc.css';

/* "Add a number" on the Do-not-call page.
 *
 * campaign-api POST /campaign/dnc/add keeps the number, a name, an optional
 * email, an optional expiry date, why, how it got here (origin 'manual':
 * typed in on this page) and who added it (MCM_CAMPAIGN_RULES_V1). */

const DncSchema = yup.object().shape({
  name: requiredString('Name', 2, 50),
  phone: yup.string().required('Phone number is required'),
});

interface AddDncProps {
  modalState: boolean;
  setModalState: (state: boolean) => void;
  editdata?: any;
}

const EMPTY = { name: '', phone: '', email: '', expires_at: '', reason: '' };

const AddDncModal: FC<AddDncProps> = ({ modalState, setModalState, editdata }) => {
  const queryClient: any = useQueryClient();
  const {
    handleSubmit,
    register,
    control,
    reset,
    formState: { errors },
  } = useForm<any>({
    defaultValues: EMPTY,
    resolver: yupResolver(DncSchema),
    mode: 'onChange',
  });

  const close = () => {
    reset(EMPTY);
    setModalState(false);
  };

  const { mutate: addNumber, isPending } = useMutation({
    mutationFn: ({ base, details }: { base: any; details: any }) => addDncWithDetails(base, details),
    /* The helper's first try is quiet, so a refusal is said here. */
    onError: (error: any) =>
      handleAlert({
        text:
          error?.response?.status === 409
            ? 'That number is already on do-not-call.'
            : error?.response?.data?.error?.message || error?.response?.data?.message || 'Could not add the number. Try again.',
        type: 'error',
      }),
    onSuccess: () => {
      handleAlert({ text: 'Number added to do-not-call', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getPersonalDncList'] });
      close();
    },
  });

  const onSubmit = (data: any) => {
    addNumber({
      base: {
        phone: data?.phone,
        name: data?.name,
        ...(data?.email ? { email: data?.email } : {}),
        /* Optional: the entry lapses on this day. Sent only when set - a
           server without expiry support refused the empty key and with it
           every add from this form (found 19 Oct 2026). */
        ...(data?.expires_at ? { expires_at: new Date(data.expires_at).toISOString() } : {}),
      },
      details: { origin: 'manual', reason: String(data?.reason || '') },
    });
  };
  const submit = () => {
    void handleSubmit(onSubmit)();
  };

  const err = (key: string) => (errors?.[key] as any)?.message as string | undefined;

  return (
    <Modal
      open={modalState}
      onClose={close}
      icon={Plus}
      title={editdata ? 'Change a blocked number' : 'Add a number'}
      sub="Blocked for every campaign in the company"
      width={460}
      foot={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn tone="primary" disabled={isPending} onClick={submit}>
            {isPending ? 'Adding…' : 'Add to do-not-call'}
          </Btn>
        </>
      }
    >
      <form
        className="cx-dnc-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        noValidate
      >
        <div className="cx-dnc-field">
          <span>Number</span>
          <Controller
            name="phone"
            control={control}
            render={({ field }) => (
              <PhoneInput {...field} country={'us'} containerClass={err('phone') ? 'phone-error' : ''} />
            )}
          />
          {err('phone') ? <em className="cx-dnc-err">{err('phone')}</em> : null}
        </div>
        <label className="cx-dnc-field">
          <span>Name</span>
          <input
            className="cx-inp"
            type="text"
            placeholder="Who the number belongs to"
            maxLength={50}
            {...register('name')}
          />
          {err('name') ? <em className="cx-dnc-err">{err('name')}</em> : null}
        </label>
        <label className="cx-dnc-field">
          <span>Email (optional)</span>
          <input className="cx-inp" type="email" placeholder="name@example.com" {...register('email')} />
        </label>
        <label className="cx-dnc-field">
          <span>Expires on (optional)</span>
          <input
            className="cx-inp"
            type="date"
            min={new Date().toISOString().slice(0, 10)}
            {...register('expires_at')}
          />
          <small>Leave it empty and the number stays blocked until someone removes it.</small>
        </label>
        <label className="cx-dnc-field">
          <span>Why (optional)</span>
          <input
            className="cx-inp"
            maxLength={200}
            placeholder="e.g. Asked not to be called"
            {...register('reason')}
          />
        </label>
        <p className="cx-dnc-note">Who added the number and when are recorded with it.</p>
        {/* Enter in a field submits. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};

export default AddDncModal;
