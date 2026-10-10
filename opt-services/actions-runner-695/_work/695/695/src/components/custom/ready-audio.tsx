import { Skeleton } from '@/components/ui/skeleton';
import { useAuthenticatedMediaUrl } from '@/hooks/use-authenticated-media';
import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';
import { useEffect, useState, type AudioHTMLAttributes } from 'react';

type ReadyAudioProps = AudioHTMLAttributes<HTMLAudioElement> & {
  authenticated?: boolean;
  errorLabel?: string;
  loadingClassName?: string;
  loadingLabel?: string;
  waitForProcessing?: boolean;
};

const ReadyAudio = ({
  authenticated = false,
  className,
  errorLabel = 'Unable to load this audio.',
  loadingClassName,
  loadingLabel,
  onCanPlay,
  onError,
  onLoadStart,
  src,
  waitForProcessing = false,
  ...props
}: ReadyAudioProps) => {
  const [isReady, setIsReady] = useState(false);
  const [hasError, setHasError] = useState(false);
  const {
    data: authenticatedSrc,
    isLoading: isAuthenticatedSrcLoading,
    isError: hasAuthenticatedSrcError,
    refetch,
  } = useAuthenticatedMediaUrl(String(src || ''), authenticated && Boolean(src), {
    retries: waitForProcessing ? 24 : 1,
    retryDelayMs: waitForProcessing ? 5000 : undefined,
    retryOnAnyError: waitForProcessing,
  });
  const resolvedSrc = authenticated ? authenticatedSrc || undefined : src;
  const isLoading = isAuthenticatedSrcLoading || !isReady;
  const isError = (hasAuthenticatedSrcError && !isAuthenticatedSrcLoading) || hasError;

  useEffect(() => {
    setIsReady(false);
    setHasError(false);
  }, [src]);

  return (
    <div className="w-full" aria-busy={isLoading && !isError}>
      {isLoading && !isError ? (
        loadingLabel ? (
          <div
            className={cn(
              'flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-600',
              loadingClassName,
            )}
            role="status"
            aria-live="polite"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            <span>{loadingLabel}</span>
          </div>
        ) : (
          <Skeleton
            className={cn('h-10 w-full rounded-full bg-gray-200', loadingClassName)}
            aria-label="Loading audio preview"
          />
        )
      ) : null}

      {isError ? (
        <div className="flex items-center justify-center gap-2 py-2 text-center text-xs text-red-500">
          <span>{errorLabel}</span>
          {authenticated ? (
            <button
              type="button"
              className="font-semibold text-primary underline underline-offset-2"
              onClick={() => {
                setHasError(false);
                void refetch();
              }}
            >
              Try again
            </button>
          ) : null}
        </div>
      ) : null}

      <audio
        {...props}
        src={resolvedSrc}
        preload="auto"
        className={cn('h-10 w-full', className, (!isReady || isError) && 'hidden')}
        onLoadStart={(event) => {
          setIsReady(false);
          setHasError(false);
          onLoadStart?.(event);
        }}
        onCanPlay={(event) => {
          setIsReady(true);
          setHasError(false);
          onCanPlay?.(event);
        }}
        onError={(event) => {
          setIsReady(false);
          setHasError(true);
          onError?.(event);
        }}
      />
    </div>
  );
};

export default ReadyAudio;
