(function () {
  var script = document.currentScript;
  if (!script) return;

  var widgetKey = script.getAttribute("data-widget-key") || "";
  if (!widgetKey) return;

  var mode = (script.getAttribute("data-widget-mode") || script.getAttribute("data-mode") || "chat").toLowerCase() === "call" ? "call" : "chat";
  var widgetId = "ai360-widget-" + mode + "-" + widgetKey.replace(/[^a-zA-Z0-9_-]/g, "");
  if (document.getElementById(widgetId)) return;

  var origin = new URL(script.src).origin;
  var position = script.getAttribute("data-position") || "bottom-right";
  var bubbleText = script.getAttribute("data-label") || "Need Help?";
  var bubbleBackground = "#e9e9e9";
  var bubbleTextColor = "#171717";
  var chatIconColor = "#171717";
  var assistOrigin = script.getAttribute("data-assist-origin") || origin;
  var chatWsUrl = script.getAttribute("data-chat-ws-url") || assistOrigin.replace(/^http/i, "ws") + "/chat/ws";
  var sessionUrl = script.getAttribute("data-session-url") || assistOrigin + "/api/embed/session";
  var frameOrigin = assistOrigin;
  var rightSide = position !== "bottom-left";
  var widgetAvailable = true;
  var isCall = mode === "call";
  var callActive = false;
  var launcherLoading = true;
  var launcherLoadingStartedAt = Date.now();
  var openAfterLoading = false;
  var minimumLauncherLoadingMs = 650;

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function endCallControlMarkup(size) {
    var controlSize = size || 48;
    var pingInset = Math.round(controlSize / -4);
    return (
      '<span data-ai360-end-call="true" role="button" aria-label="End active call" style="position:relative;display:inline-flex;width:' +
      controlSize +
      "px;height:" +
      controlSize +
      'px;flex:0 0 auto;align-items:center;justify-content:center;border-radius:999px;cursor:pointer;">' +
      '<span style="position:absolute;inset:' +
      pingInset +
      'px;border-radius:999px;background:#ef4444;opacity:.25;animation:ai360-call-ping 2.5s cubic-bezier(0,0,.2,1) infinite;"></span>' +
      '<span style="position:relative;display:inline-flex;width:100%;height:100%;align-items:center;justify-content:center;border-radius:999px;background:#ef4444;color:#fff;box-shadow:0 8px 30px rgba(0,0,0,.12);transition:transform .2s ease;">' +
      '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 13.4783L8 12.8618C8 12.8618 8 11.3964 12 11.3964C16 11.3964 16 12.8618 16 12.8618V13.2501C16 14.2065 16.7227 15.0193 17.7004 15.1626L19.7004 15.4557C20.9105 15.633 22 14.7268 22 13.5431V11.4184C22 10.8314 21.8162 10.2543 21.3703 9.85613C20.2296 8.83744 17.4208 7.00012 12 7.00012C6.25141 7.00012 3.44027 9.58281 2.44083 10.789C2.1247 11.1706 2 11.6526 2 12.1416L2 14.0645C2 15.3625 3.29561 16.2921 4.57997 15.9157L6.57997 15.3296C7.42329 15.0824 8 14.3306 8 13.4783Z" fill="currentColor"/></svg>' +
      "</span>" +
      "</span>"
    );
  }

  function buttonMarkup(unavailable) {
    var activeCall = isCall && callActive && !unavailable;
    var titleText = activeCall ? "Call is going on" : bubbleText;
    var actionText = unavailable
      ? "This widget is currently unavailable"
      : activeCall
        ? "Click to return to call"
        : isCall
          ? "Click here to talk with us"
          : "Click here to chat with us";
    var icon =
      isCall
        ? '<svg viewBox="0 0 40 40" width="24" height="24" fill="none" aria-hidden="true"><path d="M31.1423 23.2713L29.2041 22.1896C27.455 21.2135 25.1604 21.6053 23.6229 23.1428C23.6229 23.1429 21.758 25.0076 18.3768 21.6265C14.9961 18.2458 16.8599 16.3809 16.8605 16.3803C18.3979 14.8428 18.7898 12.5483 17.8136 10.7992L16.7319 8.86093C15.2579 6.21971 11.5539 5.90779 9.23228 8.22937C7.83728 9.62437 6.75181 11.3333 6.68019 13.2225C6.55963 16.4027 7.36448 21.8035 12.7821 27.2211C18.1997 32.6388 23.6006 33.4436 26.7808 33.3231C28.6699 33.2514 30.3789 32.166 31.7739 30.771C34.0955 28.4494 33.7835 24.7454 31.1423 23.2713Z" fill="currentColor"/><path d="M36.8643 17.9002C37.5458 17.7899 38.0081 17.1456 37.8978 16.4642C37.8897 16.422 37.8643 16.2863 37.8485 16.2151C37.8168 16.0729 37.7681 15.8745 37.696 15.6272C37.552 15.1326 37.3146 14.4416 36.9344 13.6122C36.1731 11.9517 34.8415 9.74205 32.5485 7.44905C30.2555 5.15605 28.0458 3.82437 26.3853 3.06312C25.5559 2.68289 24.8649 2.44555 24.3703 2.30148C24.123 2.22943 23.9246 2.18067 23.7824 2.149C23.7113 2.13316 23.6542 2.12159 23.612 2.11352L23.56 2.10393C22.8785 1.9936 22.2076 2.45168 22.0973 3.13317C21.9873 3.8127 22.4473 4.45287 23.1256 4.56591C23.1438 4.56939 23.1928 4.57894 23.2389 4.58922C23.3312 4.60978 23.4776 4.64535 23.6712 4.70174C24.0584 4.81452 24.634 5.01041 25.3434 5.33567C26.7606 5.98539 28.7176 7.15372 30.7807 9.21682C32.8438 11.2799 34.0121 13.2369 34.6618 14.6541C34.9871 15.3635 35.183 15.9391 35.2958 16.3263C35.3522 16.5199 35.408 16.7632 35.4286 16.8555C35.5416 17.5338 36.1848 18.0102 36.8643 17.9002Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M31.1152 17.5231C31.779 17.3335 32.1634 16.6416 31.9737 15.9778L30.7718 16.3212L31.9737 15.9778L31.9707 15.9673L31.9566 15.9214C31.9485 15.8963 31.9381 15.8649 31.9248 15.8275C31.8982 15.7526 31.8604 15.6537 31.8084 15.5323C31.7044 15.2895 31.5437 14.9578 31.3025 14.5502C30.8197 13.7345 30.0177 12.6208 28.7094 11.3125C27.4012 10.0043 26.2875 9.20229 25.4717 8.71949C25.0642 8.4783 24.7324 8.3176 24.4896 8.21354C24.3683 8.16154 24.2694 8.12376 24.1945 8.0972C24.1571 8.08393 24.1257 8.07346 24.1006 8.06542L24.0676 8.05515L24.0547 8.05129L24.0442 8.04824C23.3804 7.85859 22.6885 8.24295 22.4989 8.90675C22.3108 9.5649 22.6871 10.2507 23.3405 10.4471L23.3585 10.4533C23.3835 10.4622 23.4328 10.4805 23.5048 10.5114C23.6487 10.5731 23.8841 10.6849 24.1984 10.8709C24.8263 11.2425 25.7751 11.9137 26.9417 13.0803C28.1083 14.2469 28.7794 15.1956 29.1511 15.8236C29.3371 16.1379 29.4489 16.3733 29.5106 16.5171C29.5414 16.5892 29.5598 16.6385 29.5687 16.6635L29.5749 16.6815C29.7713 17.3349 30.4571 17.7112 31.1152 17.5231Z" fill="currentColor"/></svg>'
        : '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true"><path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6A2.5 2.5 0 0 1 16.5 15H10l-5 4v-12.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';
    return (
      '<span style="display:flex;flex-direction:column;gap:3px;min-width:0;">' +
      '<span style="display:flex;align-items:center;gap:6px;color:' +
      bubbleTextColor +
      ';font-size:14px;font-weight:800;line-height:1.15;">' +
      '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
      escapeHtml(titleText) +
      "</span>" +
      (unavailable
        ? '<span style="display:inline-flex;align-items:center;border-radius:999px;background:#ef4444;color:#fff;padding:2px 5px;font-size:9px;font-weight:900;line-height:1;">INACTIVE</span>'
        : "") +
      "</span>" +
      '<span style="font-size:12px;font-weight:500;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' +
      actionText +
      "</span>" +
      "</span>" +
      '<span style="display:inline-flex;width:48px;height:48px;flex:0 0 auto;align-items:center;justify-content:center;border-radius:999px;background:' +
      (activeCall ? "transparent" : chatIconColor) +
      ';color:#fff;">' +
      (activeCall ? endCallControlMarkup(48) : icon) +
      "</span>"
    );
  }

  function loadingMarkup() {
    return '<span style="display:inline-flex;width:22px;height:22px;border-radius:999px;border:3px solid rgba(100,116,139,.24);border-top-color:#64748b;animation:ai360-loader-spin .8s linear infinite;"></span>';
  }

  function renderButton() {
    if (launcherLoading) {
      button.style.minWidth = "48px";
      button.style.width = "48px";
      button.style.height = "48px";
      button.style.padding = "0";
      button.style.justifyContent = "center";
      button.style.gap = "0";
      button.style.background = "#fff";
      button.style.color = "#64748b";
      button.style.cursor = "default";
      button.innerHTML = loadingMarkup();
      return;
    }

    button.style.minWidth = "230px";
    button.style.width = "";
    button.style.height = "66px";
    button.style.padding = "9px 9px 9px 20px";
    button.style.justifyContent = "space-between";
    button.style.gap = "16px";
    button.style.background = bubbleBackground;
    button.style.color = bubbleTextColor;
    button.style.cursor = widgetAvailable ? "pointer" : "default";
    button.innerHTML = buttonMarkup(!widgetAvailable);
  }

  function setLauncherLoading(loading) {
    if (!loading) {
      var elapsed = Date.now() - launcherLoadingStartedAt;
      if (elapsed < minimumLauncherLoadingMs) {
        window.setTimeout(function () {
          setLauncherLoading(false);
        }, minimumLauncherLoadingMs - elapsed);
        return;
      }
    }
    launcherLoading = Boolean(loading);
    button.setAttribute("aria-busy", launcherLoading ? "true" : "false");
    renderButton();
    if (!launcherLoading && openAfterLoading && widgetAvailable) {
      openAfterLoading = false;
      openWidgetFrame();
    }
  }

  function setUnavailable(unavailable) {
    widgetAvailable = !unavailable;
    button.setAttribute("aria-disabled", unavailable ? "true" : "false");
    button.setAttribute("aria-label", unavailable ? "Widget unavailable" : isCall && callActive ? "Return to active call" : isCall ? "Open call" : "Open chat");
    renderButton();
  }

  function applyAgentStyle(agent) {
    if (!agent || typeof agent !== "object") return;
    bubbleBackground = agent.bubbleBackground || bubbleBackground;
    bubbleTextColor = agent.bubbleTextColor || bubbleTextColor;
    chatIconColor = agent.chatIconColor || chatIconColor;
    renderButton();
  }

  var style = document.createElement("style");
  style.textContent = "@keyframes ai360-call-ping{75%,100%{transform:scale(1.7);opacity:0}}@keyframes ai360-loader-spin{to{transform:rotate(360deg)}}";
  document.head.appendChild(style);

  var root = document.createElement("div");
  root.id = widgetId;
  root.style.position = "fixed";
  root.style.zIndex = "2147483000";
  root.style.bottom = "20px";
  root.style[rightSide ? "right" : "left"] = "20px";
  root.style.fontFamily = "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

  var launcher = document.createElement("div");
  launcher.style.display = "inline-flex";
  launcher.style.alignItems = "center";
  launcher.style.gap = "8px";
  launcher.style.maxWidth = "calc(100vw - 40px)";

  var button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", isCall ? "Open call" : "Open chat");
  button.style.border = "0";
  button.style.borderRadius = "999px";
  button.style.background = bubbleBackground;
  button.style.color = bubbleTextColor;
  button.style.boxShadow = "0 18px 42px rgba(0,0,0,.14)";
  button.style.padding = "9px 9px 9px 20px";
  button.style.minWidth = "230px";
  button.style.height = "66px";
  button.style.display = "inline-flex";
  button.style.alignItems = "center";
  button.style.justifyContent = "space-between";
  button.style.gap = "16px";
  button.style.textAlign = "left";
  button.style.cursor = "pointer";
  renderButton();

  function setCallActive(active) {
    if (!isCall) return;
    callActive = Boolean(active);
    button.innerHTML = buttonMarkup(!widgetAvailable);
    button.setAttribute("aria-label", callActive ? "Return to active call" : "Open call");
  }

  var iframe = document.createElement("iframe");
  iframe.title = isCall ? "MCM call" : "MCM chat";
  iframe.src =
    frameOrigin +
    (isCall ? "/embed/call-widget.html?key=" : "/embed/widget.html?key=") +
    encodeURIComponent(widgetKey) +
    "&parentOrigin=" +
    encodeURIComponent(window.location.origin) +
    "&chatWsUrl=" +
    encodeURIComponent(chatWsUrl) +
    "&sessionUrl=" +
    encodeURIComponent(sessionUrl);
  iframe.allow = isCall ? "microphone; autoplay; clipboard-write" : "clipboard-write";
  iframe.style.width = isCall ? "360px" : "390px";
  iframe.style.maxWidth = "calc(100vw - 40px)";
  iframe.style.height = isCall ? "580px" : "790px";
  iframe.style.maxHeight = "calc(100vh - 24px)";
  iframe.style.border = "0";
  iframe.style.borderRadius = isCall ? "28px" : "12px";
  iframe.style.boxShadow = "0 22px 70px rgba(0,0,0,.28)";
  iframe.style.background = "#fff";
  iframe.style.display = "none";

  function openWidgetFrame() {
    launcher.style.display = "none";
    iframe.style.display = "block";
  }

  button.addEventListener("click", function (event) {
    if (launcherLoading) {
      openAfterLoading = true;
      return;
    }
    if (isCall && callActive && event.target && event.target.closest && event.target.closest("[data-ai360-end-call]")) {
      if (iframe.contentWindow) iframe.contentWindow.postMessage({ type: "ai360:end-call" }, frameOrigin);
      setCallActive(false);
      return;
    }
    if (!widgetAvailable) return;
    openWidgetFrame();
  });

  window.addEventListener("message", function (event) {
    if (event.origin !== frameOrigin) return;
    if (!event.data) return;
    if (event.data.type === "ai360:availability") {
      applyAgentStyle(event.data.agent);
      setUnavailable(event.data.available === false);
      setLauncherLoading(false);
      return;
    }
    if (event.data.type === "ai360:call-state") {
      setCallActive(event.data.active === true);
      return;
    }
    if (event.data.type !== "ai360:close") return;
    iframe.style.display = "none";
    launcher.style.display = "inline-flex";
  });

  launcher.appendChild(button);
  root.appendChild(launcher);
  root.appendChild(iframe);
  document.body.appendChild(root);
})();
