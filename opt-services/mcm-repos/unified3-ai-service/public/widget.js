/**
 * Embeddable loader — the only script a customer site includes directly
 * (see routes/inboxes.ts buildEmbedSnippet). It never touches the widget
 * token beyond passing it into the iframe's URL: everything that actually
 * knows about the account/assistant lives behind that iframe, same-origin
 * with the API it talks to.
 */
(function () {
  var currentScript = document.currentScript;
  var widgetToken = currentScript && currentScript.getAttribute('data-widget-token');
  if (!widgetToken) {
    console.error('[unified3 widget] missing data-widget-token on the embed script tag');
    return;
  }
  var isPreview = currentScript.getAttribute('data-preview') === '1';

  var origin = (function () {
    var src = currentScript.src;
    var a = document.createElement('a');
    a.href = src;
    return a.protocol + '//' + a.host;
  })();

  var BUBBLE_SIZE = 60;
  var isOpen = false;
  var unreadCount = 0;
  var position = 'right'; // updated once config loads, via u3w:bubble-config

  var bubble = document.createElement('button');
  bubble.setAttribute('aria-label', 'Open chat');
  bubble.style.cssText = [
    'position:fixed', 'bottom:20px', 'right:20px', 'width:' + BUBBLE_SIZE + 'px',
    'height:' + BUBBLE_SIZE + 'px', 'border-radius:50%', 'border:none', 'cursor:pointer',
    'box-shadow:0 4px 16px rgba(0,0,0,.2)', 'z-index:2147483000', 'display:flex',
    'align-items:center', 'justify-content:center', 'transition:transform .15s ease',
    'background:#0b5cff',
  ].join(';');
  bubble.innerHTML =
    '<svg id="u3w-icon-chat" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>' +
    '<svg id="u3w-icon-close" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" style="display:none"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
    '<span id="u3w-badge" style="display:none;position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#e11d48;color:#fff;font:600 11px/18px sans-serif;text-align:center;padding:0 4px;"></span>';

  var launcherLabel = document.createElement('div');
  launcherLabel.style.cssText = [
    'position:fixed', 'bottom:34px', 'right:88px', 'max-width:220px', 'padding:8px 14px',
    'border-radius:20px', 'background:#fff', 'color:#111827', 'font:500 13px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',
    'box-shadow:0 4px 16px rgba(0,0,0,.15)', 'z-index:2147482999', 'display:none',
  ].join(';');

  var frameWrap = document.createElement('div');
  frameWrap.style.cssText = [
    'position:fixed', 'bottom:92px', 'right:20px', 'width:376px', 'max-width:calc(100vw - 32px)',
    'height:min(640px, calc(100vh - 120px))', 'border-radius:16px', 'overflow:hidden',
    'box-shadow:0 12px 40px rgba(0,0,0,.25)', 'z-index:2147483000', 'display:none',
    'background:#fff',
  ].join(';');

  function applyPosition(pos) {
    position = pos === 'left' ? 'left' : 'right';
    var side = position;
    var other = position === 'left' ? 'right' : 'left';
    bubble.style[other] = '';
    bubble.style[side] = '20px';
    frameWrap.style[other] = '';
    frameWrap.style[side] = '20px';
    launcherLabel.style[other] = '';
    launcherLabel.style[side] = '88px';
  }

  var iframe = document.createElement('iframe');
  iframe.title = 'Chat widget';
  iframe.style.cssText = 'width:100%;height:100%;border:0;';
  iframe.src =
    origin +
    '/widget-frame.html?token=' +
    encodeURIComponent(widgetToken) +
    '&origin=' +
    encodeURIComponent(window.location.origin) +
    (isPreview ? '&preview=1' : '');
  frameWrap.appendChild(iframe);

  function setOpen(open) {
    isOpen = open;
    frameWrap.style.display = open ? 'block' : 'none';
    launcherLabel.style.display = 'none';
    document.getElementById('u3w-icon-chat').style.display = open ? 'none' : 'block';
    document.getElementById('u3w-icon-close').style.display = open ? 'block' : 'none';
    if (open) {
      unreadCount = 0;
      updateBadge();
      iframe.contentWindow.postMessage({ type: 'u3w:opened' }, origin);
    }
  }

  function updateBadge() {
    var badge = document.getElementById('u3w-badge');
    if (unreadCount > 0) {
      badge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
      badge.style.display = 'block';
    } else {
      badge.style.display = 'none';
    }
  }

  bubble.addEventListener('click', function () {
    setOpen(!isOpen);
  });

  launcherLabel.addEventListener('click', function () {
    setOpen(true);
  });

  window.addEventListener('message', function (event) {
    if (event.origin !== origin || !event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'u3w:new-message' && !isOpen) {
      unreadCount += 1;
      updateBadge();
    }
    if (event.data.type === 'u3w:accent-color' && event.data.color) {
      bubble.style.background = event.data.color;
    }
    if (event.data.type === 'u3w:bubble-config') {
      applyPosition(event.data.position);
      if (event.data.color) bubble.style.background = event.data.color;
      if (event.data.launcherTitle && !isOpen) {
        launcherLabel.textContent = event.data.launcherTitle;
        launcherLabel.style.display = 'block';
      } else {
        launcherLabel.style.display = 'none';
      }
    }
  });

  applyPosition('right');
  document.body.appendChild(frameWrap);
  document.body.appendChild(bubble);
  document.body.appendChild(launcherLabel);
})();
