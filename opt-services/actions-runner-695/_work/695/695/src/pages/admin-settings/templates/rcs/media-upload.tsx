import { useRef, useState, type FC } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import { uploadInboxApiRcsTemplateMedia } from '@/services/api/inbox-api';

interface IMediaUploadProps {
  mediaUrl?: string;
  onChange: (mediaUrl: string, mediaType: 'image' | 'video') => void;
  label?: string;
}

const ACCEPTED_TYPES = 'image/jpeg,image/png,video/mp4';

const MediaUpload: FC<IMediaUploadProps> = ({ mediaUrl, onChange, label }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const { mutate: mutateUpload, isPending } = useMutation({
    mutationFn: uploadInboxApiRcsTemplateMedia,
    onSuccess: (res, file) => {
      const url = res?.data?.data?.url;
      if (url) onChange(url, file.type.startsWith('video') ? 'video' : 'image');
    },
    onError: (error: any) => {
      handleAlert({
        text: error?.response?.data?.error?.message || 'That did not upload. Try again.',
        type: 'error',
      });
    },
  });

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    mutateUpload(file);
  };

  return (
    <div className="flex flex-col gap-1.5">
      {label && <p className="text-sm font-medium text-gray-900 dark:text-foreground">{label}</p>}
      <p className="text-xs text-gray-500 dark:text-muted-foreground">Supports JPG or PNG images, and MP4 video.</p>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_TYPES}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          handleFile(file);
        }}
      />
      {mediaUrl ? (
        <div className="relative rounded-lg border border-gray-200 dark:border-border overflow-hidden">
          {mediaUrl.match(/\.mp4($|\?)/i) ? (
            <video src={mediaUrl} className="w-full h-40 object-cover" muted controls />
          ) : (
            <img src={mediaUrl} alt="Uploaded media" className="w-full h-40 object-cover" />
          )}
          <button
            type="button"
            onClick={() => onChange('', 'image')}
            className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center"
          >
            <Icon name="CloseIcon" className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center cursor-pointer transition-colors ${
            isDragging
              ? 'border-primary bg-primary/5'
              : 'border-gray-300 dark:border-border bg-gray-50 dark:bg-muted/40'
          }`}
        >
          <Icon name="UploadLineIcon" className="w-5 h-5 text-gray-400" />
          <span className="text-sm text-gray-600 dark:text-muted-foreground">
            {isPending ? 'Uploading...' : 'Click to upload or drag and drop'}
          </span>
        </div>
      )}
    </div>
  );
};

export default MediaUpload;
