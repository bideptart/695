/* Direct-upload images for the RCS sender-registration wizard's public
 * profile (logo, banner) — see rcs-sender-registration-wizard-build.md.
 * Until this existed, Step 2's Logo/Banner fields were paste-a-URL-only.
 *
 * WHY inbox-api, NOT default-api's generic media pipeline
 *
 * This first shipped on default-api's `mediaUploadUrl` (`POST /api/media/
 * upload/url` + a presigned PUT), the same primitive `lib/company-logo.ts`
 * and the fax/MMS send flows already use. That works fine for the company
 * logo (read back through an *authenticated* route — see that file's own
 * header comment: "so one company cannot read another's") because its
 * only readers are people already signed into this app. It does NOT work
 * for Infobip: a carrier has no session with this app to authenticate
 * with, so a URL only reachable behind a login is not actually usable as
 * a sender's public-facing brand asset.
 *
 * Moved to inbox-api instead, where this exact problem — a file an
 * outside provider has to fetch with no session — was already solved
 * once, for outbound message attachments (Attachment#file_url /
 * Api::PublicAttachmentsController): upload through the normal
 * authenticated endpoint, read back through a separate, deliberately
 * unauthenticated, signed-token route. Api::InboxesController#
 * upload_logo_image/#upload_banner_image + Api::
 * PublicRcsSenderImagesController do the same thing here (see those
 * actions' own header comments for the one difference: this token does
 * not expire, since a sender's logo/banner is a standing brand asset,
 * not a one-time send).
 */

import {
  uploadInboxApiRcsLogoImage,
  uploadInboxApiRcsBannerImage,
  type InboxApiInbox,
} from '@/services/api/inbox-api';

export const RCS_IMAGE_ACCEPTED_TYPES = ['image/jpeg', 'image/jpg', 'image/png'] as const;

/* Matches the wizard's own "Max size: 1 MB" copy for both Logo and Banner
   — also enforced server-side (Channel::RcsInfobip::RCS_IMAGE_MAX_SIZE_MB),
   this is just the client-side check that saves an upload round trip. */
export const RCS_IMAGE_MAX_BYTES = 1 * 1024 * 1024;

export interface RcsImageSpec {
  kind: 'logo' | 'banner';
  label: string;
  recommendedWidth: number;
  recommendedHeight: number;
}

export const RCS_LOGO_SPEC: RcsImageSpec = {
  kind: 'logo',
  label: 'Logo',
  recommendedWidth: 224,
  recommendedHeight: 224,
};

export const RCS_BANNER_SPEC: RcsImageSpec = {
  kind: 'banner',
  label: 'Banner',
  recommendedWidth: 1440,
  recommendedHeight: 448,
};

export interface RcsImageCheck {
  ok: boolean;
  /* Said in words a person can act on, never a code — same convention as
     lib/company-logo.ts's LogoCheck. */
  reason?: string;
}

const formatBytes = (bytes: number): string => {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
};

/* Hard checks — type and size — enforced before anything is sent, so a
   refusal costs nobody an upload. The backend enforces the same two
   (Channel::RcsInfobip#acceptable_logo_image/#acceptable_banner_image);
   this is just the client-side copy of that, not the real gate. */
export const checkRcsImageFile = (file: File | null | undefined): RcsImageCheck => {
  if (!file) return { ok: false, reason: 'No file was chosen.' };

  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, reason: 'That file is empty. Try exporting it again.' };
  }

  const type = String(file.type || '').toLowerCase();
  if (!RCS_IMAGE_ACCEPTED_TYPES.includes(type as (typeof RCS_IMAGE_ACCEPTED_TYPES)[number])) {
    return { ok: false, reason: 'Only .jpg, .jpeg, or .png images are accepted.' };
  }

  if (size > RCS_IMAGE_MAX_BYTES) {
    return {
      ok: false,
      reason: `That file is ${formatBytes(size)}. The most this image can be is ${formatBytes(RCS_IMAGE_MAX_BYTES)}.`,
    };
  }

  return { ok: true };
};

/* Recommended, not required (the wizard's own copy says so) — reads the
   file's real pixel dimensions so the caller can mention it without
   blocking the upload over it. Resolves `null` rather than rejecting if
   the browser can't decode the file as an image, so a caller can just
   skip the advisory instead of having to handle a failure here too. */
export const readImageDimensions = (file: File): Promise<{ width: number; height: number } | null> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });

export const dimensionsAdvice = (
  spec: RcsImageSpec,
  dims: { width: number; height: number } | null,
): string | null => {
  if (!dims) return null;
  if (dims.width === spec.recommendedWidth && dims.height === spec.recommendedHeight) return null;
  return `That image is ${dims.width} × ${dims.height}px. ${spec.label} is recommended at ${spec.recommendedWidth} × ${spec.recommendedHeight}px — it will still upload, but may be cropped or padded when it's shown.`;
};

/* Upload one file to inbox-api and hand back the public URL Infobip's
   own systems can fetch with no session — the backend already computes
   it (Channel::RcsInfobip#logo_image_url/#banner_image_url) and returns
   it as part of the updated inbox, so nothing is built client-side here. */
export const uploadRcsImage = async (params: {
  inboxId: number | string;
  spec: RcsImageSpec;
  file: File;
}): Promise<string> => {
  const { inboxId, spec, file } = params;

  const uploader = spec.kind === 'logo' ? uploadInboxApiRcsLogoImage : uploadInboxApiRcsBannerImage;
  const response = await uploader(inboxId, file);
  const channel: any = (response.data?.data as InboxApiInbox | undefined)?.channel || {};
  const url = spec.kind === 'logo' ? channel.logo_url : channel.banner_url;

  if (!url) throw new Error('Upload succeeded but no URL came back.');
  return url;
};
