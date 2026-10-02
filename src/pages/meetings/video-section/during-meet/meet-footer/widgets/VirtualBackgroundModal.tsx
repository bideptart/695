import { useJitsi } from '@/hooks/use-jitsi';
import { getVirtualBackgroundList } from '@/services/jitsi/virtual-background/constants';
import { toggleBackgroundEffect } from '@/services/jitsi/virtual-background/toggleBackgroundsEffect';
import { stopAndDisposeJitsiTrack } from '@/services/jitsi/media-cleanup';
import { Ban } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LiveDialog } from '../../room-ui';
import { errorText } from '@/lib/request-error-redaction';

export const NO_BACKGROUND = {
  backgroundEffectEnabled: false,
  selectedThumbnail: 'none',
  backgroundType: null,
  blurValue: null,
  virtualSource: null,
};

export const BLUR_BACKGROUND = {
  backgroundEffectEnabled: true,
  selectedThumbnail: 'blur',
  backgroundType: 'blur',
  blurValue: 25,
  virtualSource: null,
};

export const imageBackground = (image: { uuid: string; background: string }) => ({
  backgroundEffectEnabled: true,
  selectedThumbnail: image.uuid,
  backgroundType: 'image',
  blurValue: null,
  virtualSource: image.background,
});

/** None / Blur / pictures. Shared by this dialog and the pre-join lobby. */
export const BackgroundPicker = ({
  selected,
  backgrounds,
  onPick,
  disabled = false,
}: {
  selected: string;
  backgrounds: Array<{ uuid: string; background: string }>;
  onPick: (options: any) => void;
  disabled?: boolean;
}) => (
  <div className="live-bg-grid" role="group" aria-label="Background">
    <button
      type="button"
      className={`live-bg-thumb${selected === 'none' ? ' active' : ''}`}
      aria-pressed={selected === 'none'}
      disabled={disabled}
      onClick={() => onPick(NO_BACKGROUND)}
    >
      <span className="live-bg-swatch swatch-none">
        <Ban className="h-4 w-4" />
      </span>
      <span className="live-bg-label">None</span>
    </button>
    <button
      type="button"
      className={`live-bg-thumb${selected === 'blur' ? ' active' : ''}`}
      aria-pressed={selected === 'blur'}
      disabled={disabled}
      onClick={() => onPick(BLUR_BACKGROUND)}
    >
      <span className="live-bg-swatch swatch-blur" />
      <span className="live-bg-label">Blur</span>
    </button>
    {backgrounds.map((image, index) => (
      <button
        key={image.uuid}
        type="button"
        className={`live-bg-thumb${selected === image.uuid ? ' active' : ''}`}
        aria-pressed={selected === image.uuid}
        aria-label={`Background ${index + 1}`}
        disabled={disabled}
        onClick={() => onPick(imageBackground(image))}
      >
        <span className="live-bg-swatch">
          <img src={image.background} alt="" loading="lazy" />
        </span>
        <span className="live-bg-label">Picture {index + 1}</span>
      </button>
    ))}
  </div>
);

/*
 * "Background & effects" (prototype dlgEffects). Same mechanics as before:
 * a private preview track shows the choice, and Apply sets the effect on the
 * real local camera track and stores it in the Jitsi context.
 */
const VirtualBackgroundModal = ({
  handleClose = () => null,
  onApplied,
}: {
  handleClose?: () => void;
  onApplied?: () => void;
}) => {
  const { localVideoTrack, cameraDeviceId, virtualBackgroundOptions, setVirtualBackgroundOptions } =
    useJitsi();
  const videoRef = useRef<any>(null);
  const [backgroundList, setBackgroundList] = useState<any[]>([]);
  const [isApplying, setIsApplying] = useState(false);
  const [options, setOptions] = useState<any>(virtualBackgroundOptions || NO_BACKGROUND);
  const [previewVideoTrack, setPreviewVideoTrack] = useState<any>(null);

  useEffect(() => {
    getVirtualBackgroundList().then((response: any) => {
      if (response?.status === 200) setBackgroundList(response.data || []);
    });
  }, []);

  useEffect(() => {
    // Initialize options from context when modal opens
    if (virtualBackgroundOptions) {
      setOptions(virtualBackgroundOptions);
    }
  }, [virtualBackgroundOptions]);

  useEffect(() => {
    const trackToAttach = previewVideoTrack || localVideoTrack;
    const videoElement = videoRef.current;
    if (videoElement && trackToAttach) {
      trackToAttach.attach(videoElement);
    }

    return () => {
      if (videoElement && trackToAttach) {
        trackToAttach.detach(videoElement);
      }
    };
  }, [localVideoTrack, previewVideoTrack]);

  useEffect(() => {
    let mounted = true;
    let createdTrack: any = null;

    const createPreviewTrack = async () => {
      if (!window?.JitsiMeetJS?.createLocalTracks) return;

      try {
        const createdTracks = await window.JitsiMeetJS.createLocalTracks({
          devices: ['video'],
          ...(cameraDeviceId ? { cameraDeviceId } : {}),
        });
        createdTrack = createdTracks.find((track: any) => track?.getType?.() === 'video');
        if (mounted && createdTrack) {
          setPreviewVideoTrack(createdTrack);
        } else if (createdTrack) {
          void stopAndDisposeJitsiTrack(createdTrack);
        }
      } catch (error) {
        console.error('Failed to create virtual background preview track:', errorText(error));
      }
    };

    createPreviewTrack();

    return () => {
      mounted = false;
      if (createdTrack) {
        void stopAndDisposeJitsiTrack(createdTrack);
      }
    };
  }, [cameraDeviceId]);

  useEffect(() => {
    if (!previewVideoTrack || !options) return;

    toggleBackgroundEffect(options, previewVideoTrack);
  }, [options, previewVideoTrack]);

  const applyVirtualBackground = async () => {
    if (localVideoTrack && options) {
      setIsApplying(true);
      try {
        await toggleBackgroundEffect(options, localVideoTrack);

        // Save the applied background options to context
        setVirtualBackgroundOptions(options);

        const video: any = document.querySelector('#custom_jitsi_LVideo_container');
        if (video && localVideoTrack.stream) {
          video.srcObject = localVideoTrack.stream;

          const playPromise = video.play();
          if (playPromise !== undefined) {
            playPromise.then(() => video.play()).catch(() => video.pause());
          }
        }
        onApplied?.();
      } finally {
        setIsApplying(false);
      }
    }
    handleClose();
  };

  const selected =
    !options?.backgroundEffectEnabled || !options?.selectedThumbnail
      ? 'none'
      : String(options.selectedThumbnail);

  return (
    <LiveDialog open={true} onClose={handleClose} title="Background & effects">
      <div className="live-fx-preview">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          style={{
            transform: 'rotateY(180deg)',
          }}
        />
      </div>
      <h3 className="live-dlg-h">Backgrounds</h3>
      <BackgroundPicker selected={selected} backgrounds={backgroundList} onPick={setOptions} />
      <div className="live-dialog-actions">
        <button type="button" className="live-btn" onClick={handleClose}>
          Cancel
        </button>
        <button
          type="button"
          className="live-btn live-btn-primary"
          disabled={!localVideoTrack || isApplying}
          onClick={applyVirtualBackground}
        >
          {isApplying ? 'Applying…' : 'Apply'}
        </button>
      </div>
    </LiveDialog>
  );
};

export default VirtualBackgroundModal;
