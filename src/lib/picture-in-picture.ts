import { useEffect, useState, type RefObject } from 'react';

/*
 * Picture-in-picture for meeting video (prototype: PiP in the start popup and
 * in the room, automatic when you switch tabs). Uses the browser's video PiP;
 * the automatic part is Chrome's media-session "enterpictureinpicture" action,
 * which it offers to pages that are using the camera or microphone.
 */

export const pipSupported = () =>
  typeof document !== 'undefined' &&
  Boolean((document as any).pictureInPictureEnabled) &&
  typeof HTMLVideoElement !== 'undefined' &&
  'requestPictureInPicture' in HTMLVideoElement.prototype;

/** Open PiP for this video, or close it if it is already the PiP video. */
export const togglePictureInPicture = async (video: HTMLVideoElement | null | undefined) => {
  if (!video || !pipSupported()) return false;
  try {
    if (document.pictureInPictureElement === video) {
      await document.exitPictureInPicture();
      return false;
    }
    if (video.readyState < 1)
      await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
    await video.requestPictureInPicture();
    return true;
  } catch (err) {
    console.warn('Picture-in-picture failed', err);
    return false;
  }
};

/** Whether this video is the one currently shown in picture-in-picture. */
export const usePictureInPictureActive = (ref: RefObject<HTMLVideoElement | null>) => {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const onEnter = () => setActive(true);
    const onLeave = () => setActive(false);
    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    setActive(document.pictureInPictureElement === video);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
    };
  });
  return active;
};

/**
 * Lets the browser open PiP on its own when you switch away from the tab
 * (Chrome 120+, for pages using the camera or mic). Only one video can own
 * this at a time; the caller passes the main stage video.
 */
export const useAutoPictureInPicture = (
  ref: RefObject<HTMLVideoElement | null>,
  enabled: boolean,
) => {
  useEffect(() => {
    const session: any = (navigator as any).mediaSession;
    if (!enabled || !session?.setActionHandler || !pipSupported()) return;
    try {
      session.setActionHandler('enterpictureinpicture', () => {
        const video = ref.current;
        if (video && document.pictureInPictureElement !== video)
          void video.requestPictureInPicture().catch(() => null);
      });
    } catch {
      // This browser does not know the action: the PiP button still works.
      return;
    }
    return () => {
      try {
        session.setActionHandler('enterpictureinpicture', null);
      } catch {
        // already gone
      }
    };
  }, [ref, enabled]);
};
