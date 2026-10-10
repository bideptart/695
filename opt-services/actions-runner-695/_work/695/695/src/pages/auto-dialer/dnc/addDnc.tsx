import { FC } from 'react';
import { Plus } from 'lucide-react';
import * as yup from 'yup';
import { requiredString } from '@/lib/schema';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import { addDncCampaign } from '@/services/api';
import PhoneInput from 'react-phone-input-2';
import { Btn, Modal } from '../shared/cx';
import './dnc.css';

/* "Add a number" on the Do-not-call page.
 *
 * The server (campaign-api POST /campaign/dnc/add) takes a number, a name, an
 * optional email and an optional expiry date - nothing else is stored. There
 * is no reason field because the server would drop it, so the form does not
 * pretend to keep one; it says so instead. */

const DncSchema = yup.object().shape({
  name: requiredString('Name', 2, 50),
  phone: yup.string().required('Phone number is required'),
});

interface AddDncProps {
  modalState: boolean;
  setModalState: (state: boolean) => void;
  editdata?: any;
}

const EMPTY = { name: '', phone: '', email: '', expires_at: '' };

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
    mutationFn: addDncCampaign,
    onSuccess: () => {
      handleAlert({ text: 'Number added to do-not-call', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getPersonalDncList'] });
      close();
    },
  });

  const onSubmit = (data: any) => {
    addNumber({
      /* Optional: the entry lapses on this day (blank = permanent). */
      expires_at: data?.expires_at ? new Date(data.expires_at).toISOString() : null,
      phone: data?.phone,
      name: data?.name,
      ...(data?.email ? { email: data?.email } : {}),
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
        <p className="cx-dnc-note">
          The server keeps the number, name, email and expiry date. It doesn&apos;t record a reason or
          who added the number yet.
        </p>
        {/* Enter in a field submits. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};

export default AddDncModal;
