import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import { useJitsi } from '@/hooks/use-jitsi';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { userMeetingFeedback } from '@/services/api';
import { useMutation } from '@tanstack/react-query';
import { Star, Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useRecordingUpload } from '@/services/jitsi/browser-recorder';
import { useNavigate, useSearchParams } from 'react-router-dom';
import MeetingShell from '../meeting-shell';

const PostMeetLayout = ({ meetState }: { meetState?: any }) => {
  const { isMeetingEnded, userName, userEmail } = useJitsi();
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState('');
  const [isSubmit, setIsSubmit] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const meetingId = searchParams?.get('meetCode') || '';
  const { user } = useUser();
  const postMeetingRedirectPath = user?.isGuest && !user?.uuid ? '/' : '/video';
  /* A meeting tab opened from the Meetings page closes itself when you are
     done; any other tab goes back to Meetings (guests: home). */
  const doLeave = () => {
    if (window.opener && !window.opener.closed) {
      window.close();
      return;
    }
    navigate(postMeetingRedirectPath);
  };
  /* Closing the tab mid-upload killed the recording (it never reached
     Recordings), so leaving waits until the upload has finished. */
  const upload = useRecordingUpload();
  const isUploading = upload.state === 'uploading';
  const [leaveWhenSaved, setLeaveWhenSaved] = useState(false);
  useEffect(() => {
    if (leaveWhenSaved && !isUploading) doLeave();
  }, [leaveWhenSaved, isUploading]);
  const leave = () => {
    if (isUploading) {
      setLeaveWhenSaved(true);
      return;
    }
    doLeave();
  };

  const { mutate, isPending } = useMutation({
    mutationFn: userMeetingFeedback,
    mutationKey: ['userMeetingFeedback'],
    onSuccess: () => setIsSubmit(true),
    // Failures were silent, so feedback looked sent when it was not.
    onError: (error: any) =>
      handleAlert({
        type: 'error',
        text:
          error?.response?.data?.error?.message || "Couldn't save your feedback. Please try again.",
      }),
  });

  const getReasonMessage = () => {
    const reason = isMeetingEnded?.reason;
    switch (reason) {
      case 'ALL':
        return 'Host has ended the meeting.';
      case 'ENDED':
        return 'Meeting has been over.';
      case 'SINGLE':
        return 'You have been removed from the meeting by host.';
      default:
        return reason;
    }
  };
  const handleSubmit = () => {
    const info = user?.user_info || {};
    const portalName = [info.first_name || user?.first_name, info.last_name || user?.last_name]
      .filter(Boolean)
      .join(' ');
    const name =
      (user?.uuid ? portalName : '') || user?.guest_info?.name || userName || 'Participant';
    const email =
      (user?.uuid ? info.email || user?.email : '') || user?.guest_info?.email || userEmail || '';
    if (!email) {
      handleAlert({
        type: 'error',
        text: "Couldn't find your email address to save the feedback.",
      });
      return;
    }
    mutate({
      name: String(name).trim(),
      email: String(email).trim(),
      feedback: comment.trim(),
      meetingId: meetingId || meetState?.meetUniqueKey || '',
      rating,
    });
  };

  return (
    <MeetingShell
      status="Meeting ended"
      meetingName={meetState?.meetName}
      hostName={meetState?.hostName}
      meetingCode={meetState?.meetUniqueKey || meetingId}
      width="narrow"
    >
      <div className="flex w-full flex-col items-center gap-3 rounded-xl border border-gray-200 bg-white p-7 text-center shadow-sm">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-ucass-primary-100 text-primary">
          <Check className="h-6 w-6" />
        </div>
        <h5 className="text-lg font-semibold text-gray-900">Your meeting has ended</h5>
        {isMeetingEnded?.reason && (
          <div className="text-sm font-medium text-gray-700">{getReasonMessage()}</div>
        )}
        {upload.state !== 'idle' && (
          <div
            className="w-full max-w-[480px] rounded-lg border border-gray-200 bg-gray-50 p-3 text-left"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center justify-between text-sm font-medium text-gray-800">
              <span>
                {isUploading
                  ? 'Saving your recording… keep this page open'
                  : upload.state === 'saved'
                    ? 'Recording saved to Recordings'
                    : 'The recording could not be saved; a copy was downloaded'}
              </span>
              {isUploading && <span>{Math.round(upload.progress * 100)}%</span>}
            </div>
            {isUploading && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-200">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${Math.max(3, Math.round(upload.progress * 100))}%` }}
                />
              </div>
            )}
            {leaveWhenSaved && isUploading && (
              <p className="mt-2 text-xs text-gray-600">
                This page will close as soon as it is saved.
              </p>
            )}
          </div>
        )}
        <p className="text-center text-sm text-gray-600">
          How was the call? Your rating and feedback help us improve.
        </p>
        {!isSubmit ? (
          <>
            <div className="flex gap-3 my-4">
              {[1, 2, 3, 4, 5].map((num) => (
                <Star
                  key={num}
                  onClick={() => setRating(num)}
                  className={`w-7 h-7 cursor-pointer transition-all ${
                    num <= rating
                      ? 'fill-yellow-500 text-yellow-500'
                      : 'text-muted-foreground hover:fill-yellow-500 hover:text-yellow-500'
                  }`}
                />
              ))}
            </div>
            <div className="w-full max-w-[480px]">
              <textarea
                placeholder="Write feedback (optional)..."
                rows={4}
                value={comment}
                maxLength={500}
                onChange={(e) => {
                  const value = e?.target?.value;
                  if (value?.length >= 500) {
                    handleAlert({
                      type: 'error',
                      text: 'Feedback must not exceed 500 characters.',
                    });
                  } else {
                    setComment(value);
                  }
                }}
                className={`border w-full border-gray-300 rounded-xl text-sm p-3 hover:border-primary focus:border-primary focus-visible:border-primary focus-visible:outline-none`}
              />
            </div>
            <div className="flex gap-2 mt-3">
              <Button variant={'transparent'} onClick={leave}>
                Skip
              </Button>
              <Button variant={'outline'} disabled={isPending || rating < 1} onClick={handleSubmit}>
                {isPending ? <Loader variant="blue" /> : 'Submit'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <h5 className="text-sm font-medium text-gray-900">Thanks for your feedback</h5>
            <Button variant={'primary'} onClick={leave}>
              Done
            </Button>
          </>
        )}
      </div>
    </MeetingShell>
  );
};

export default PostMeetLayout;
