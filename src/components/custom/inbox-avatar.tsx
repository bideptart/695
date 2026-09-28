import { useRef, useState, type MouseEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Upload, X, Loader2 } from 'lucide-react';
import { AuthenticatedImage } from './authenticated-media';
import AlertConfirm from './alert-confirm';
import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import { darkenColor, handleAlert, lightenColorWithAlpha, stringToColour } from '@/lib/utils';
import { uploadInboxApiAvatar, deleteInboxApiAvatar } from '@/services/api/inbox-api';

/**
 * Per-inbox "Channel Avatar" — display everywhere an inbox is shown
 * (channels/index.tsx's inbox list), plus optional upload/remove when
 * `allowUpload` is set (each channel type's inbox-settings Settings tab:
 * website-inbox-settings.tsx, email-inbox-settings.tsx,
 * social-inbox-settings.tsx, rcs-inbox-settings.tsx). Modeled directly on
 * Floatchat-web-app's `next/avatar/Avatar.vue` used the same two ways
 * there (Settings.vue's `allow-upload` avatar, Index.vue's read-only list
 * avatar) — backed by Api::InboxesController's avatar/upload_avatar/
 * destroy_avatar endpoints (Phase 7, task #7).
 *
 * `avatarUrl` requires the Authorization bearer token like every other
 * inbox-api resource (see InboxApiInbox#avatar_url's own comment) —
 * rendered through AuthenticatedImage, which resolves it to a blob: URL,
 * rather than a plain <img src>, which would 401.
 */

// Matches Inbox::AVATAR_CONTENT_TYPES / AVATAR_MAX_SIZE_MB
// (mcm-repos/inbox-api/app/models/inbox.rb) — client-side copy of the same
// check the backend enforces (Inbox#acceptable_avatar), so a rejection
// costs nobody an upload round trip; the backend remains the real gate.
const ACCEPTED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif'];
const MAX_BYTES = 15 * 1024 * 1024;

const initialsOf = (name: string) =>
  (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');

export interface InboxAvatarProps {
  inboxId: number | string;
  name: string;
  avatarUrl?: string | null;
  /** Channel-type icon shown when no avatar is set — e.g. the same
   * IconType channels/index.tsx's getChannelTypeDefinition already looks
   * up for this inbox's channel type. */
  fallbackIcon?: IconType | null;
  /** Pixel size of the square/rounded avatar box. */
  size?: number;
  /** Shows the hover-to-upload overlay and remove ("x") button. Omit for
   * read-only display (the inbox list). */
  allowUpload?: boolean;
  /** Called with the new avatar_url ('' after a remove) once an
   * upload/delete round trip succeeds, so the caller can update its own
   * copy of the inbox without refetching. */
  onChange?: (avatarUrl: string) => void;
  /** true -> fully circular (both channel-settings screens use this,
   * matching Floatchat-web-app's `rounded-full` inbox Avatar). Ignored
   * when `radiusClassName` is given. */
  roundedFull?: boolean;
  /** Explicit corner-radius class, overriding `roundedFull` — e.g. the
   * inbox list's `rounded-lg` badge (channels/index.tsx), matching that
   * row's previous plain-icon badge shape. */
  radiusClassName?: string;
  className?: string;
}

const InboxAvatar = ({
  inboxId,
  name,
  avatarUrl,
  fallbackIcon,
  size = 64,
  allowUpload = false,
  onChange,
  roundedFull = false,
  radiusClassName,
  className = '',
}: InboxAvatarProps) => {
  const [isBusy, setIsBusy] = useState(false);
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasAvatar = Boolean(avatarUrl);
  const queryClient = useQueryClient();

  /* Inbox#avatar_url is keyed only by inbox id (mcm-repos/inbox-api/app/
     models/inbox.rb), not by the attachment itself, so replacing or
     removing the avatar leaves the URL STRING unchanged -- and
     useAuthenticatedMediaUrl's query (['authenticated-media', url],
     staleTime: Infinity) would otherwise keep serving the blob: URL it
     already cached for that same string. Drop both the old and new
     avatarUrl's cache entries whenever this component's own upload/
     delete changes them, so AuthenticatedImage always re-fetches. */
  const invalidateAvatarCache = (...urls: (string | null | undefined)[]) => {
    urls.filter(Boolean).forEach((url) => {
      queryClient.removeQueries({ queryKey: ['authenticated-media', url] });
    });
  };

  const nameColour = stringToColour(name || '') || '#60646C';
  const initialsBg = lightenColorWithAlpha(nameColour, 5);
  const initialsText = darkenColor(nameColour, 90);

  const handleFile = async (file: File | undefined | null) => {
    if (!file || isBusy) return;

    const type = String(file.type || '').toLowerCase();
    if (!ACCEPTED_TYPES.includes(type)) {
      handleAlert({ type: 'error', text: 'Only .jpg, .jpeg, .png, or .gif images are accepted.' });
      return;
    }
    if (file.size > MAX_BYTES) {
      handleAlert({ type: 'error', text: 'That image is too large. The most an avatar can be is 15 MB.' });
      return;
    }

    setIsBusy(true);
    try {
      const res = await uploadInboxApiAvatar(inboxId, file);
      const nextAvatarUrl = res.data?.data?.avatar_url || '';
      invalidateAvatarCache(avatarUrl, nextAvatarUrl);
      onChange?.(nextAvatarUrl);
      handleAlert({ type: 'success', text: 'Avatar uploaded.' });
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text:
          err?.response?.data?.error?.message ||
          err?.message ||
          'That did not upload. Check your connection and try again — nothing has changed.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  // The "x" badge only opens the confirmation modal — the actual DELETE
  // call happens in handleConfirmRemove, once the user confirms.
  const handleRequestRemove = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!hasAvatar || isBusy) return;
    setShowRemoveConfirm(true);
  };

  const handleConfirmRemove = async () => {
    setIsBusy(true);
    try {
      await deleteInboxApiAvatar(inboxId);
      invalidateAvatarCache(avatarUrl);
      onChange?.('');
      setShowRemoveConfirm(false);
      handleAlert({ type: 'success', text: 'Avatar removed.' });
    } catch (err: any) {
      handleAlert({
        type: 'error',
        text: err?.response?.data?.error?.message || err?.message || 'Failed to remove the avatar.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const shapeClass = radiusClassName || (roundedFull ? 'rounded-full' : 'rounded-xl');

  return (
    <span
      className={`group/inbox-avatar relative inline-flex shrink-0 align-middle ${className}`}
      style={{ width: size, height: size }}
    >
      {allowUpload && hasAvatar && (
        <button
          type="button"
          title="Remove avatar"
          onClick={handleRequestRemove}
          className="absolute -right-1.5 -top-1.5 z-20 flex size-5 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 opacity-0 shadow-sm transition-opacity duration-150 group-hover/inbox-avatar:opacity-100 hover:text-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-400"
        >
          <X className="size-3" />
        </button>
      )}

      <span
        role="img"
        aria-label={name}
        className={`relative flex h-full w-full items-center justify-center overflow-hidden ${shapeClass} ${
          hasAvatar ? '' : 'bg-gray-100 dark:bg-gray-700'
        } ${allowUpload ? 'cursor-pointer' : ''}`}
        style={!hasAvatar && !fallbackIcon ? { backgroundColor: initialsBg, color: initialsText } : undefined}
        onClick={allowUpload && !isBusy ? () => fileInputRef.current?.click() : undefined}
      >
        {hasAvatar ? (
          <AuthenticatedImage src={avatarUrl || ''} alt={name} className="h-full w-full object-cover" />
        ) : fallbackIcon ? (
          <Icon name={fallbackIcon} className="size-1/2 text-gray-500 dark:text-gray-400" />
        ) : (
          <span className="select-none text-sm font-semibold">{initialsOf(name) || '?'}</span>
        )}

        {allowUpload && (
          <>
            <span
              className={`absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity duration-150 group-hover/inbox-avatar:opacity-100 ${
                isBusy ? 'opacity-100' : ''
              }`}
            >
              {isBusy ? (
                <Loader2 className="size-4 animate-spin text-white" />
              ) : (
                <Upload className="size-4 text-white" />
              )}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/jpg,image/gif"
              className="hidden"
              disabled={isBusy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                handleFile(file);
              }}
            />
          </>
        )}
      </span>

      {allowUpload && (
        <AlertConfirm
          open={showRemoveConfirm}
          setOpen={setShowRemoveConfirm}
          headerText="Remove this avatar?"
          descriptionTextComp={
            <div className="text-sm text-gray-600 dark:text-gray-300">
              This removes the current avatar for <strong>{name}</strong>. You can upload a new one
              any time.
            </div>
          }
          confirmBtnText="Yes, remove it"
          closeBtnText="Cancel"
          apiLoading={isBusy}
          onConfirm={handleConfirmRemove}
        />
      )}
    </span>
  );
};

export default InboxAvatar;
