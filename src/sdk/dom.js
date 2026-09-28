// Ported/trimmed from Floatchat-web-app: app/javascript/sdk/DOMHelpers.js
import { SDK_CSS } from './styles';

export const addClasses = (elm, classes) => {
  if (elm) elm.classList.add(...classes.split(' ').filter(Boolean));
};

export const removeClasses = (elm, classes) => {
  if (elm) elm.classList.remove(...classes.split(' ').filter(Boolean));
};

export const toggleClass = (elm, cls) => {
  if (elm) elm.classList.toggle(cls);
};

export const loadCSS = () => {
  if (document.getElementById('cw-widget-styles')) return;
  const css = document.createElement('style');
  css.innerHTML = SDK_CSS;
  css.id = 'cw-widget-styles';
  document.body.appendChild(css);
};

// When a SPA host swaps <body>, its script may keep running while our nodes are
// gone. Re-attach them if a fresh body lacks them.
const restoreElement = (id, newBody) => {
  const el = document.getElementById(id);
  const fresh = newBody && newBody.querySelector(`#${id}`);
  if (el && !fresh && newBody) newBody.appendChild(el);
};

export const restoreWidgetInDOM = newBody => {
  restoreElement('cw-bubble-holder', newBody);
  restoreElement('cw-widget-holder', newBody);
  restoreElement('cw-widget-styles', newBody);
};

// Notify the widget iframe of host-page URL changes (referrer tracking).
export const onLocationChangeListener = onChange => {
  let oldHref = document.location.href;
  const referrerHost = document.location.host;
  onChange({ referrerURL: oldHref, referrerHost });

  const observer = new MutationObserver(() => {
    if (oldHref !== document.location.href) {
      oldHref = document.location.href;
      onChange({ referrerURL: oldHref, referrerHost });
    }
  });
  observer.observe(document.querySelector('body'), { childList: true, subtree: true });
};
