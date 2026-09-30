import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { validateMeet } from '@/services/api';
import { useMutation } from '@tanstack/react-query';
import { handleAlert } from '@/lib/utils';
import { getApiErrorMessage } from '../lib/list-feedback';
import { CloseIcon } from '@/assets/icons';
import { useState } from 'react';
import Loader from '@/components/custom/loader';
interface IJoinMeeting {
  modalState: boolean;
  setModalState: (state: boolean) => void;
  formInstance?: any;
}
const JoinMeetingModal = ({ modalState, setModalState }: IJoinMeeting) => {
  const [localValue, setLocalValue] = useState('');

  const { mutate: mutateValidateMeet, isPending } = useMutation({
    mutationFn: validateMeet,
    mutationKey: ['validateMeeting'],
    onSuccess: async (data: any) => {
      const { meetingId } = data?.data?.data?.result || {};
      if (!meetingId) {
        handleAlert({ text: "That meeting couldn't be found. Check the ID and try again.", type: 'error' });
        return;
      }
      window.open(`/video-meet?meetCode=${meetingId}`);
      setModalState(false);
    },
    onError: (error: any) => {
      // Only ever navigate to a meeting the server has confirmed. A 500, an
      // auth error, or a dropped connection is not a reason to open a call
      // with unvalidated input.
      handleAlert({
        text: getApiErrorMessage(error, "That meeting couldn't be found. Check the ID and try again."),
        type: 'error',
      });
    },
  });

  const handleJoinMeet = () => {
    if (!localValue.trim()) return;
    mutateValidateMeet({ meetingId: localValue.trim() });
  };
  return (
    <Dialog open={modalState} onOpenChange={setModalState}>
      <DialogContent
        className="mcm-video-area vm-modal vm-join-modal sm:w-1/2 md:w-1/4 p-3 max-h-[99%] overflow-y-auto"
        showCloseButton={false}
      >
        <div className="vm-modal-head flex flex-col gap-1.5  text-900/80 ">
          <div className="vm-modal-title font-semibold truncate text-md flex items-center justify-between">
            Join A Meeting
            <div
              onClick={() => setModalState(false)}
              className="vm-modal-close cursor-pointer text-gray-500 ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none"
            >
              <CloseIcon className="w-3 h-3" />
            </div>
          </div>
        </div>

        <DialogDescription>
          <div className="vm-join-body flex flex-col bg-white">
            <div className="flex flex-col gap-4">
              <Input
                className="vm-input"
                placeholder="Enter meeting ID"
                value={localValue}
                onChange={(e) => setLocalValue(e.target.value)}
                maxLength={120}
              />
              {/* <Input
                label={'Meeting ID'}
                {...register('meeting_id')}
                placeholder="Enter meeting ID"
                // value={watch('meeting_id')}
                // onChange={(e) => setValue('meeting_id', e.target.value, { shouldValidate: true })}
              /> */}
            </div>
          </div>
        </DialogDescription>
        <div className="vm-modal-foot flex justify-end gap-2 w-full">
          <Button
            variant={'transparent'}
            className="vm-btn vm-btn-ghost"
            onClick={() => setModalState(false)}
            type="button"
          >
            Cancel
          </Button>
          <Button
            variant={'primary'}
            className="vm-btn vm-btn-primary"
            type="submit"
            onClick={handleJoinMeet}
            disabled={isPending || localValue == ''}
          >
            {isPending && <Loader variant="blue" />} Join
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default JoinMeetingModal;
