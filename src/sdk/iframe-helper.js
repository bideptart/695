// Ported/trimmed from Floatchat-web-app: app/javascript/sdk/IFrameHelper.js
import { addClasses, removeClasses, loadCSS, onLocationChangeListener } from './dom';
import {
  body,
  widgetHolder,
  bubbleHolder,
  chatBubble,
  closeBubble,
  createBubbleHolder,
  createBubbleIcon,
  onClickChatBubble,
  onBubbleClick,
  setBubbleText,
  addUnreadClass,
  removeUnreadClass,
  setBubbleToggleHandler,
  isWidgetColorLighter,
} from './bubble';
import { isExpandedView } from './settings';
import {
  removeCookie, setCookie, newSessionKey, sessionCookieName, identityCookieName,
} from './cookies';

const FRAME_ID = 'floatchat_live_chat_widget';
const MSG_PREFIX = 'floatchat-widget:';

export const IFrameHelper = {
  // `baseUrl` is this app's own origin, which serves `/widget/inbox-widget.html`
  // as a static page (see that file's own header comment for why it isn't a React
  // route). `identity` (name/email/phone), when the host page already has it saved
  // for this website, rides along so the widget can skip re-asking for it in the
  // pre-chat form.
  //
  // Website-widget-consolidation Phase 2 (final) -- message creation always goes
  // through inbox-api now (see index.js's header comment), so this always builds
  // the inbox-api widget URL. inbox-widget.html talks directly to inbox-api's own
  // absolute origin (`inboxApiUrl`, not proxied through `baseUrl`) since that page
  // has no Vite env access of its own.
  getUrl: ({ baseUrl, websiteToken, sessionKey, hostname, autoStart, identity, inboxApiUrl }) => {
    return `${baseUrl}/widget/inbox-widget.html?website_token=${encodeURIComponent(websiteToken)}` +
      `&session_key=${encodeURIComponent(sessionKey)}` +
      `&host=${encodeURIComponent(hostname || '')}` +
      `&inbox_api_url=${encodeURIComponent(inboxApiUrl || '')}` +
      (autoStart ? '&start=1' : '') +
      (identity ? `&identity=${encodeURIComponent(JSON.stringify(identity))}` : '');
  },

  getAppFrame: () => document.getElementById(FRAME_ID),
  getBubbleHolder: () => document.getElementsByClassName('woot--bubble-holder'),

  createFrame: ({ baseUrl, websiteToken, sessionKey, identity, inboxApiUrl }) => {
    if (IFrameHelper.getAppFrame()) return;
    loadCSS();

    const iframe = document.createElement('iframe');
    iframe.src = IFrameHelper.getUrl({
      baseUrl,
      websiteToken,
      sessionKey,
      hostname: window.location.hostname,
      identity,
      inboxApiUrl,
    });
    iframe.allow =
      'camera;microphone;fullscreen;display-capture;picture-in-picture;clipboard-write;';
    iframe.id = FRAME_ID;
    iframe.style.visibility = 'hidden';

    const s = window.$floatchat;
    let holderClassName = `woot-widget-holder woot--hide woot-elements--${s.position}`;
    if (s.hideMessageBubble) holderClassName += ' woot-widget--without-bubble';
    addClasses(widgetHolder, holderClassName);
    widgetHolder.id = 'cw-widget-holder';
    widgetHolder.appendChild(iframe);
    body.appendChild(widgetHolder);

    IFrameHelper.initPostMessageCommunication();
    IFrameHelper.initWindowSizeListener();
    IFrameHelper.preventDefaultScroll();
  },

  sendMessage: (key, value = {}) => {
    const frame = IFrameHelper.getAppFrame();
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage(
        MSG_PREFIX + JSON.stringify({ event: key, ...value }),
        '*'
      );
    }
  },

  initPostMessageCommunication: () => {
    window.addEventListener('message', e => {
      if (typeof e.data !== 'string' || e.data.indexOf(MSG_PREFIX) !== 0) return;
      let message;
      try {
        message = JSON.parse(e.data.replace(MSG_PREFIX, ''));
      } catch {
        return;
      }
      const handler = IFrameHelper.events[message.event];
      if (typeof handler === 'function') handler(message);
    });
  },

  initWindowSizeListener: () => {
    window.addEventListener('resize', () => IFrameHelper.toggleCloseButton());
  },

  preventDefaultScroll: () => {
    widgetHolder.addEventListener('wheel', event => {
      const { deltaY } = event;
      const atTop = widgetHolder.scrollTop === 0 && deltaY < 0;
      const atBottom =
        widgetHolder.offsetHeight + widgetHolder.scrollTop === widgetHolder.scrollHeight &&
        deltaY > 0;
      if (atTop || atBottom) event.preventDefault();
    });
  },

  setFrameHeightToFitContent: (extraHeight, isFixedHeight) => {
    const iframe = IFrameHelper.getAppFrame();
    if (iframe) {
      iframe.setAttribute(
        'style',
        `height: ${isFixedHeight ? `${extraHeight}px` : '100%'} !important`
      );
    }
  },

  toggleCloseButton: () => {
    const isMobile = window.matchMedia('(max-width: 668px)').matches;
    IFrameHelper.sendMessage('toggle-close-button', { isMobile });
  },

  events: {
    // Widget iframe finished booting -> build the launcher bubble, push config.
    loaded: message => {
      const s = window.$floatchat;
      s.hasLoaded = true;
      IFrameHelper.sendMessage('config-set', {
        position: s.position,
        hideMessageBubble: s.hideMessageBubble,
        launcherTitle: s.launcherTitle,
      });
      IFrameHelper.onLoad({ widgetColor: (message.config && message.config.widgetColor) || s.widgetColor });
      IFrameHelper.toggleCloseButton();
      if (s.identityToken) IFrameHelper.sendMessage('set-identity', { widget_auth_token: s.identityToken });
    },

    setBubbleLabel: message => setBubbleText(window.$floatchat.launcherTitle || message.label),

    toggleBubble: state => {
      const props = {};
      if (state === 'open') props.toggleValue = true;
      else if (state === 'close') props.toggleValue = false;
      onBubbleClick(props);
    },

    closeWindow: () => {
      onBubbleClick({ toggleValue: false });
      removeUnreadClass();
    },

    setUnreadMode: () => {
      addUnreadClass();
      onBubbleClick({ toggleValue: true });
    },
    resetUnreadMode: () => removeUnreadClass(),

    handleNotificationDot: event => {
      if (window.$floatchat.hideMessageBubble) return;
      const bubbleEl = document.querySelector('.woot-widget-bubble');
      if (!bubbleEl) return;
      if (event.unreadMessageCount > 0) addClasses(bubbleEl, 'unread-notification');
      else removeClasses(bubbleEl, 'unread-notification');
    },

    updateIframeHeight: message => {
      const { extraHeight = 0, isFixedHeight } = message;
      IFrameHelper.setFrameHeightToFitContent(extraHeight, isFixedHeight);
    },

    onBubbleToggle: isOpen => {
      IFrameHelper.sendMessage('toggle-open', { isOpen });
    },

    // Widget captured/updated the visitor's name/email/phone (pre-chat form or the
    // email-collect card) — persist it on the host page, first-party per website,
    // same scoping as the session cookie. A later reset() on THIS website carries it
    // forward (see below); a different website has no such cookie and starts fresh.
    identitySet: message => {
      const s = window.$floatchat;
      if (!s) return;
      const identity = { name: message.name || null, email: message.email || null, phone: message.phone || null };
      s.identity = identity;
      try {
        setCookie(identityCookieName(s.websiteToken), JSON.stringify(identity));
      } catch {
        /* storage unavailable — identity just won't survive a reset, non-fatal */
      }
    },

    // Widget asked to start over (e.g. after ending a conversation, or the
    // visitor clicking "Start a new conversation" once a resolved thread is
    // locked) — rotate the session key and reload the iframe so it boots a
    // fresh conversation. `autoStart` skips the landing screen and jumps
    // straight into the pre-chat form / chat, since the visitor already
    // asked to start over.
    reset: message => {
      const s = window.$floatchat;
      if (!s) return;
      removeCookie(sessionCookieName(s.websiteToken));
      const newKey = newSessionKey();
      setCookie(sessionCookieName(s.websiteToken), newKey);
      s.sessionKey = newKey;
      const iframe = IFrameHelper.getAppFrame();
      if (iframe) {
        iframe.src = IFrameHelper.getUrl({
          baseUrl: s.baseUrl,
          websiteToken: s.websiteToken,
          sessionKey: newKey,
          hostname: window.location.hostname,
          autoStart: !!(message && message.autoStart),
          identity: s.identity,
          inboxApiUrl: s.inboxApiUrl,
        });
      }
    },
  },

  onLoad: ({ widgetColor }) => {
    const s = window.$floatchat;
    const iframe = IFrameHelper.getAppFrame();
    iframe.style.visibility = '';

    if (IFrameHelper.getBubbleHolder().length) return;
    createBubbleHolder(s.hideMessageBubble);
    onLocationChangeListener(({ referrerURL, referrerHost }) =>
      IFrameHelper.sendMessage('change-url', { referrerURL, referrerHost })
    );

    let className = 'woot-widget-bubble';
    let closeBtnClassName = `woot-elements--${s.position} woot-widget-bubble woot--close woot--hide`;
    if (isWidgetColorLighter(widgetColor)) {
      className += ' woot-widget-bubble-color--lighter';
      closeBtnClassName += ' woot-widget-bubble-color--lighter';
    }

    const chatIcon = createBubbleIcon({
      className,
      target: chatBubble,
      widgetColor,
      type: s.type,
      position: s.position,
    });
    addClasses(closeBubble, closeBtnClassName);

    chatIcon.style.background = isExpandedView(s.type) ? widgetColor : 'transparent';
    closeBubble.style.background = widgetColor;

    bubbleHolder.appendChild(chatIcon);
    bubbleHolder.appendChild(closeBubble);
    onClickChatBubble();

    setBubbleToggleHandler(isOpen => {
      IFrameHelper.events.onBubbleToggle(isOpen);
    });

    if (s.launcherTitle) setBubbleText(s.launcherTitle);
  },
};
