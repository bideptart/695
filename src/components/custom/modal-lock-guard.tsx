import { useEffect } from 'react';

/**
 * Releases a scroll/pointer lock that no dialog is holding any more.
 *
 * WHAT GOES WRONG
 *
 * A Radix modal locks the page while it is open: `pointer-events: none` and
 * `data-scroll-locked` on <body>, removed again by the close half of its
 * lifecycle. A dialog that is *unmounted while still open* never runs that
 * half, so the lock is left behind - the page keeps its picture and silently
 * stops taking clicks and scrolling, which reads as the app having frozen.
 *
 * The usual way to unmount one open is `{thing ? <Dialog open> : null}`, where
 * clearing `thing` removes the Dialog and its close handling in the same
 * render. That shape appears in a couple of dozen places here. They are worth
 * fixing one at a time - the dialpad permission prompt, which showed on every
 * page load and so hit this most often, is fixed at source - but a page that
 * cannot be clicked is bad enough that it should not depend on having found
 * every one of them.
 *
 * So: if the page is locked and nothing is actually open, unlock it. The check
 * is the honest one - an open dialog in the DOM - rather than a timer, so a
 * dialog that is genuinely open is never interfered with.
 */

const OPEN_MODAL = [
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[data-radix-popper-content-wrapper]',
].join(',');

const isLocked = () =>
  document.body.style.pointerEvents === 'none' || document.body.hasAttribute('data-scroll-locked');

const releaseIfStale = () => {
  if (!isLocked()) return;
  if (document.querySelector(OPEN_MODAL)) return;
  document.body.style.removeProperty('pointer-events');
  /* The library's own `overflow: hidden` rule is written against this
     attribute, so dropping it restores scrolling as well. */
  document.body.removeAttribute('data-scroll-locked');
};

const ModalLockGuard = () => {
  useEffect(() => {
    /* Watched rather than polled: the lock is applied and removed by attribute
       writes on <body>, and dialogs arrive and leave as children of it. */
    const observer = new MutationObserver(() => {
      /* One frame later, so a dialog that is mid-swap - one closing as the
         next opens - is not mistaken for nothing being open. */
      requestAnimationFrame(releaseIfStale);
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['style', 'data-scroll-locked'],
      childList: true,
      subtree: true,
    });
    releaseIfStale();
    return () => observer.disconnect();
  }, []);

  return null;
};

export default ModalLockGuard;
