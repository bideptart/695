import { useEffect, useRef, useState, type FC } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import { uploadInboxApiRcsTemplateMedia } from '@/services/api/inbox-api';

interface IMediaUploadProps {
  mediaUrl?: string;
  onChange: (mediaUrl: string, mediaType: 'image' | 'video', previewUrl: string) => void;
  label?: string;
}

const ACCEPTED_TYPES = 'image/jpeg,image/png,video/mp4';

const MediaUpload: FC<IMediaUploadProps> = ({ mediaUrl, onChange, label }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [_previewIsVideo, setPreviewIsVideo] = useState(false);
  const [fileName, setFileName] = useState<string>('');

  const hasFile = Boolean(previewUrl || mediaUrl);

  useEffect(() => {
    return () => {
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const { mutate: mutateUpload, isPending } = useMutation({
    mutationFn: uploadInboxApiRcsTemplateMedia,
    onSuccess: (res, file) => {
      const url = res?.data?.data?.url;
      if (url) onChange(url, file.type.startsWith('video') ? 'video' : 'image', previewUrl);
    },
    onError: (error: any) => {
      if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
      setPreviewUrl('');
      setFileName('');
      onChange('', 'image', '');
      handleAlert({
        text: error?.response?.data?.error?.message || 'That did not upload. Try again.',
        type: 'error',
      });
    },
  });

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
    const blob = URL.createObjectURL(file);
    setPreviewUrl(blob);
    setPreviewIsVideo(file.type.startsWith('video'));
    setFileName(file.name);
    mutateUpload(file);
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setPreviewIsVideo(false);
    setFileName('');
    onChange('', 'image', '');
  };

  return (
    <div className="flex flex-col gap-1.5">
      {label && <p className="text-sm font-medium text-gray-900 dark:text-foreground">{label}</p>}
      <p className="text-xs text-gray-500 dark:text-muted-foreground">
        Supports JPG or PNG images, and MP4 video.
      </p>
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

      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center cursor-pointer transition-colors ${
          isDragging
            ? 'border-primary bg-primary/5'
            : hasFile
            ? 'border-primary/40 bg-primary/5 dark:bg-primary/10'
            : 'border-gray-300 dark:border-border bg-gray-50 dark:bg-muted/40'
        }`}
      >
        <Icon name="UploadLineIcon" className="w-5 h-5 text-gray-400" />
        {hasFile ? (
          <>
            <span className="text-sm font-medium text-gray-700 dark:text-foreground">
              {isPending ? 'Uploading…' : 'File selected — click to replace'}
            </span>
            <span className="text-xs text-gray-500 dark:text-muted-foreground truncate max-w-full px-2">
              {fileName || mediaUrl?.split('/').pop() || ''}
            </span>
            {!isPending && (
              <button
                type="button"
                onClick={handleRemove}
                className="mt-1 text-xs text-red-500 hover:underline"
              >
                Remove
              </button>
            )}
          </>
        ) : (
          <span className="text-sm text-gray-600 dark:text-muted-foreground">
            Click to upload or drag and drop
          </span>
        )}
      </div>
    </div>
  );
};

export default MediaUpload;
