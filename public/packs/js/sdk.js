this.floatchatSDKBundle=(function(){"use strict";const D=`
:root {
  --b-100: #F2F3F7;
  --s-700: #37546D;
}

.woot-widget-holder {
  box-shadow: 0 5px 40px rgba(0, 0, 0, .16);
  opacity: 1;
  will-change: transform, opacity;
  transform: translateY(0);
  overflow: hidden !important;
  position: fixed !important;
  transition: opacity 0.2s linear, transform 0.25s linear;
  z-index: 2147483000 !important;
}

.woot-widget-holder iframe {
  border: 0;
  color-scheme: normal;
  height: 100% !important;
  width: 100% !important;
  max-height: 100vh !important;
}

.woot-widget-bubble {
  background: transparent;
  border-radius: 100px;
  border-width: 0px;
  bottom: 20px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .16) !important;
  cursor: pointer;
  height: 60px;
  padding: 0px;
  position: fixed;
  user-select: none;
  width: 60px;
  z-index: 2147483000 !important;
  overflow: hidden;
}

.woot-widget-bubble.unread-notification::after {
  content: '';
  position: absolute;
  width: 12px;
  height: 12px;
  background: #ff4040;
  border-radius: 100%;
  top: 0px;
  right: 0px;
  border: 2px solid #ffffff;
  transition: background 0.2s ease;
}

.woot-widget-bubble.woot-widget--expanded {
  bottom: 24px;
  display: flex;
  height: 48px !important;
  width: auto !important;
  align-items: center;
}

.woot-widget-bubble.woot-widget--expanded div {
  align-items: center;
  color: #fff;
  display: flex;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Oxygen-Sans, Ubuntu, Cantarell, Helvetica Neue, Arial, sans-serif;
  font-size: 16px;
  font-weight: 500;
  justify-content: center;
  padding-right: 20px;
  width: auto !important;
}

.woot-widget-bubble.woot-widget--expanded.woot-widget-bubble-color--lighter div {
  color: var(--s-700);
}

.woot-widget-bubble.woot-widget--expanded svg {
  height: 20px;
  margin: 14px 8px 14px 16px;
  width: 20px;
}

.woot-widget-bubble.woot-elements--left {
  left: 20px;
}

.woot-widget-bubble.woot-elements--right {
  right: 20px;
}

.woot-widget-bubble:hover {
  background: transparent;
  box-shadow: 0 8px 32px rgba(0, 0, 0, .4) !important;
}

.woot-widget-bubble svg {
  all: revert;
  display: block;
  height: 60px;
  margin: 0;
  width: 60px;
}

@media only screen and (min-width: 667px) {
  .woot-widget-holder.woot-elements--left { left: 20px; }
  .woot-widget-holder.woot-elements--right { right: 20px; }
}

.woot--close:hover { opacity: 1; }

.woot--close::before, .woot--close::after {
  background-color: #fff;
  content: ' ';
  display: inline;
  height: 22px;
  left: 30px;
  position: absolute;
  top: 19px;
  width: 2px;
}

.woot-widget-bubble-color--lighter.woot--close::before,
.woot-widget-bubble-color--lighter.woot--close::after {
  background-color: var(--s-700);
}

.woot--close::before { transform: rotate(45deg); }
.woot--close::after { transform: rotate(-45deg); }

.woot--hide {
  bottom: -100vh !important;
  top: unset !important;
  opacity: 0;
  visibility: hidden !important;
  z-index: -1 !important;
}

.woot-widget--without-bubble { bottom: 20px !important; }

.woot-widget-holder.woot--hide { transform: translateY(40px); }

.woot-widget-bubble.woot--close {
  transform: translateX(0px) scale(1) rotate(0deg);
  transition: transform 300ms ease, opacity 100ms ease, visibility 0ms linear 0ms, bottom 0ms linear 0ms;
}
.woot-widget-bubble.woot--close.woot--hide {
  transform: translateX(8px) scale(.75) rotate(45deg);
  transition: transform 300ms ease, opacity 200ms ease, visibility 0ms linear 500ms, bottom 0ms ease 200ms;
}

.woot-widget-bubble {
  transform-origin: center;
  will-change: transform, opacity;
  transform: translateX(0) scale(1) rotate(0deg);
  transition: transform 300ms ease, opacity 100ms ease, visibility 0ms linear 0ms, bottom 0ms linear 0ms;
}
.woot-widget-bubble.woot--hide {
  transform: translateX(8px) scale(.75) rotate(-30deg);
  transition: transform 300ms ease, opacity 200ms ease, visibility 0ms linear 500ms, bottom 0ms ease 200ms;
}

.woot-widget-bubble.woot-widget--expanded {
  transform: translateX(0px);
  transition: transform 300ms ease, opacity 100ms ease, visibility 0ms linear 0ms, bottom 0ms linear 0ms;
}
.woot-widget-bubble.woot-widget--expanded.woot--hide {
  transform: translateX(8px);
  transition: transform 300ms ease, opacity 200ms ease, visibility 0ms linear 500ms, bottom 0ms ease 200ms;
}

@media only screen and (max-width: 667px) {
  .woot-widget-holder {
    height: 100%;
    right: 0;
    top: 0;
    width: 100%;
  }
  .woot-widget-holder iframe { min-height: 100% !important; }
  .woot-widget-bubble.woot--close {
    bottom: 60px;
    opacity: 0;
    visibility: hidden !important;
    z-index: -1 !important;
  }
}

@media only screen and (min-width: 667px) {
  .woot-widget-holder {
    border-radius: 16px;
    bottom: 104px;
    height: calc(90% - 64px - 20px);
    max-height: 640px !important;
    min-height: 250px !important;
    width: 400px !important;
  }
}

.woot-hidden { display: none !important; }
`,c=(e,t)=>{e&&e.classList.add(...t.split(" ").filter(Boolean))},m=(e,t)=>{e&&e.classList.remove(...t.split(" ").filter(Boolean))},x=(e,t)=>{e&&e.classList.toggle(t)},H=()=>{if(document.getElementById("cw-widget-styles"))return;const e=document.createElement("style");e.innerHTML=D,e.id="cw-widget-styles",document.body.appendChild(e)},R=e=>{let t=document.location.href;const o=document.location.host;e({referrerURL:t,referrerHost:o}),new MutationObserver(()=>{t!==document.location.href&&(t=document.location.href,e({referrerURL:t,referrerHost:o}))}).observe(document.querySelector("body"),{childList:!0,subtree:!0})},_=["standard","expanded_bubble"],K=e=>_.includes(e)?e:_[0],S=e=>e==="expanded_bubble",V=()=>{const e=window.floatchatSettings||{};return{position:e.position==="left"?"left":"right",type:K(e.type),launcherTitle:e.launcherTitle||"",hideMessageBubble:e.hideMessageBubble||!1}},X="0 0 20.46 20.46",v="brand",q=[{tag:"circle",attrs:{cx:"10.23",cy:"10.23",r:"10.23",fill:v}},{tag:"circle",attrs:{cx:"10.46",cy:"10.06",r:"6.22",fill:"#7f9bbc"}},{tag:"circle",attrs:{cx:"10.23",cy:"9.87",r:"6.22",fill:"#FFFFFF"}},{tag:"path",attrs:{fill:"#FFFFFF",d:"M5.8,14.23l-.71,2.21s-.08.42.42.37c.4-.19,2.32-1.21,2.32-1.21"}},{tag:"path",attrs:{fill:"#7f9bbc",d:"M7.51,12.31s-.03-.23.28-.18c.24.13.64,1.33,2.62,1.33,1.83-.12,2.32-1.29,2.32-1.29,0,0,.36-.14.35.18s-1.18,1.48-2.7,1.48c-2.03.05-2.87-1.5-2.87-1.5Z"}},{tag:"path",attrs:{fill:v,d:"M7.45,12.2s-.03-.23.28-.18c.24.13.64,1.33,2.62,1.33,1.83-.12,2.32-1.29,2.32-1.29,0,0,.36-.14.35.18s-1.18,1.48-2.7,1.48c-2.03.05-2.87-1.5-2.87-1.5Z"}}],z=(e,t)=>{const o={...e.attrs};return o.fill===v&&(o.fill=t),{...e,attrs:o}},P=(e="#000000")=>{const t=e&&e.trim()||"#000000";return q.map(o=>z(o,t))},$="http://www.w3.org/2000/svg",k=document.getElementsByTagName("body")[0],d=document.createElement("div"),b=document.createElement("div"),B=document.createElement("button"),u=document.createElement("button");document.createElement("span");const T=(e,t={})=>{const o=document.createElementNS($,e);return Object.entries(t).forEach(([n,s])=>o.setAttributeNS(null,n,s)),o},E=(e,t)=>{const o=T(t.tag,t.attrs||{});(t.children||[]).forEach(n=>E(o,n)),e.appendChild(o)},j=e=>{let t=(e||"#000000").replace("#","");t.length===3&&(t=t.split("").map(a=>a+a).join(""));const o=parseInt(t.slice(0,2),16)||0,n=parseInt(t.slice(2,4),16)||0,s=parseInt(t.slice(4,6),16)||0;return(.299*o+.587*n+.114*s)/255>.75},F=e=>{const t=document.getElementById("woot-widget--expanded__text");t&&(t.innerText=e)},J=({className:e,target:t,widgetColor:o,type:n,position:s})=>{let a=`${e} woot-elements--${s}`;const l=T("svg",{id:"woot-widget-bubble-icon",width:"60",height:"60",viewBox:X,fill:"none"});if(l.setAttribute("xmlns",$),P(o).forEach(r=>E(l,r)),t.appendChild(l),S(n)){const r=document.createElement("div");r.id="woot-widget--expanded__text",r.innerText="",t.appendChild(r),a+=" woot-widget--expanded"}return t.className=a,t.title="Open chat window",t},W=e=>{e&&c(b,"woot-hidden"),c(b,"woot--bubble-holder"),b.id="cw-bubble-holder",k.appendChild(b)};let L=()=>{};const G=e=>{L=e},p=(e={})=>{const{toggleValue:t}=e,n=!!(window.floatchatSDK||{}).isOpen;if(n===t)return;const s=t===void 0?!n:t;window.floatchatSDK&&(window.floatchatSDK.isOpen=s),x(B,"woot--hide"),x(u,"woot--hide"),x(d,"woot--hide"),L(s),s||B.focus()},Y=()=>{b.addEventListener("click",()=>p())},Z=()=>c(document.querySelector(".woot-widget-holder"),"has-unread-view"),M=()=>m(document.querySelector(".woot-widget-holder"),"has-unread-view"),I=e=>{const t=document.cookie.match(new RegExp("(?:^|; )"+e+"=([^;]*)"));return t?decodeURIComponent(t[1]):null},f=(e,t)=>{const o=new Date(Date.now()+31536e6).toUTCString();document.cookie=e+"="+encodeURIComponent(t)+"; expires="+o+"; path=/; SameSite=Lax"},A=e=>{document.cookie=e+"=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"},C=()=>window.crypto&&window.crypto.randomUUID?window.crypto.randomUUID():"w"+Date.now()+Math.random().toString(16).slice(2),h=e=>"fc_conversation_"+e,O=e=>"fc_identity_"+e,N="floatchat_live_chat_widget",U="floatchat-widget:",i={getUrl:({baseUrl:e,websiteToken:t,sessionKey:o,hostname:n,autoStart:s,identity:a,inboxApiUrl:l})=>`${e}/widget/inbox-widget.html?website_token=${encodeURIComponent(t)}&session_key=${encodeURIComponent(o)}&host=${encodeURIComponent(n||"")}&inbox_api_url=${encodeURIComponent(l||"")}`+(s?"&start=1":"")+(a?`&identity=${encodeURIComponent(JSON.stringify(a))}`:""),getAppFrame:()=>document.getElementById(N),getBubbleHolder:()=>document.getElementsByClassName("woot--bubble-holder"),createFrame:({baseUrl:e,websiteToken:t,sessionKey:o,identity:n,inboxApiUrl:s})=>{if(i.getAppFrame())return;H();const a=document.createElement("iframe");a.src=i.getUrl({baseUrl:e,websiteToken:t,sessionKey:o,hostname:window.location.hostname,identity:n,inboxApiUrl:s}),a.allow="camera;microphone;fullscreen;display-capture;picture-in-picture;clipboard-write;",a.id=N,a.style.visibility="hidden";const l=window.$floatchat;let r=`woot-widget-holder woot--hide woot-elements--${l.position}`;l.hideMessageBubble&&(r+=" woot-widget--without-bubble"),c(d,r),d.id="cw-widget-holder",d.appendChild(a),k.appendChild(d),i.initPostMessageCommunication(),i.initWindowSizeListener(),i.preventDefaultScroll()},sendMessage:(e,t={})=>{const o=i.getAppFrame();o&&o.contentWindow&&o.contentWindow.postMessage(U+JSON.stringify({event:e,...t}),"*")},initPostMessageCommunication:()=>{window.addEventListener("message",e=>{if(typeof e.data!="string"||e.data.indexOf(U)!==0)return;let t;try{t=JSON.parse(e.data.replace(U,""))}catch(n){return}const o=i.events[t.event];typeof o=="function"&&o(t)})},initWindowSizeListener:()=>{window.addEventListener("resize",()=>i.toggleCloseButton())},preventDefaultScroll:()=>{d.addEventListener("wheel",e=>{const{deltaY:t}=e,o=d.scrollTop===0&&t<0,n=d.offsetHeight+d.scrollTop===d.scrollHeight&&t>0;(o||n)&&e.preventDefault()})},setFrameHeightToFitContent:(e,t)=>{const o=i.getAppFrame();o&&o.setAttribute("style",`height: ${t?`${e}px`:"100%"} !important`)},toggleCloseButton:()=>{const e=window.matchMedia("(max-width: 668px)").matches;i.sendMessage("toggle-close-button",{isMobile:e})},events:{loaded:e=>{const t=window.$floatchat;t.hasLoaded=!0,i.sendMessage("config-set",{position:t.position,hideMessageBubble:t.hideMessageBubble,launcherTitle:t.launcherTitle}),i.onLoad({widgetColor:e.config&&e.config.widgetColor||t.widgetColor}),i.toggleCloseButton(),t.identityToken&&i.sendMessage("set-identity",{widget_auth_token:t.identityToken})},setBubbleLabel:e=>F(window.$floatchat.launcherTitle||e.label),toggleBubble:e=>{const t={};e==="open"?t.toggleValue=!0:e==="close"&&(t.toggleValue=!1),p(t)},closeWindow:()=>{p({toggleValue:!1}),M()},setUnreadMode:()=>{Z(),p({toggleValue:!0})},resetUnreadMode:()=>M(),handleNotificationDot:e=>{if(window.$floatchat.hideMessageBubble)return;const t=document.querySelector(".woot-widget-bubble");t&&(e.unreadMessageCount>0?c(t,"unread-notification"):m(t,"unread-notification"))},updateIframeHeight:e=>{const{extraHeight:t=0,isFixedHeight:o}=e;i.setFrameHeightToFitContent(t,o)},onBubbleToggle:e=>{i.sendMessage("toggle-open",{isOpen:e})},identitySet:e=>{const t=window.$floatchat;if(!t)return;const o={name:e.name||null,email:e.email||null,phone:e.phone||null};t.identity=o;try{f(O(t.websiteToken),JSON.stringify(o))}catch(n){}},reset:e=>{const t=window.$floatchat;if(!t)return;A(h(t.websiteToken));const o=C();f(h(t.websiteToken),o),t.sessionKey=o;const n=i.getAppFrame();n&&(n.src=i.getUrl({baseUrl:t.baseUrl,websiteToken:t.websiteToken,sessionKey:o,hostname:window.location.hostname,autoStart:!!(e&&e.autoStart),identity:t.identity,inboxApiUrl:t.inboxApiUrl}))}},onLoad:({widgetColor:e})=>{const t=window.$floatchat,o=i.getAppFrame();if(o.style.visibility="",i.getBubbleHolder().length)return;W(t.hideMessageBubble),R(({referrerURL:l,referrerHost:r})=>i.sendMessage("change-url",{referrerURL:l,referrerHost:r}));let n="woot-widget-bubble",s=`woot-elements--${t.position} woot-widget-bubble woot--close woot--hide`;j(e)&&(n+=" woot-widget-bubble-color--lighter",s+=" woot-widget-bubble-color--lighter");const a=J({className:n,target:B,widgetColor:e,type:t.type,position:t.position});c(u,s),a.style.background=S(t.type)?e:"transparent",u.style.background=e,b.appendChild(a),b.appendChild(u),Y(),G(l=>{i.events.onBubbleToggle(l)}),t.launcherTitle&&F(t.launcherTitle)}},Q="https://inbox-api.mycountrymobile.com",ee=e=>{try{const t=I(O(e));return t?JSON.parse(t):null}catch(t){return null}},y={run:({websiteToken:e,baseUrl:t,inboxApiUrl:o}={})=>{if(!e){console.error("Floatchat: websiteToken is required");return}const n=o||Q;if(window.$floatchat&&window.$floatchat.hasLoaded)return;const s=t||window.location.origin,a=V(),l=h(e);let r=I(l);r||(r=C(),f(l,r)),window.$floatchat={baseUrl:s,websiteToken:e,sessionKey:r,identity:ee(e),hasLoaded:!1,isOpen:!1,identityToken:null,widgetColor:"#000000",inboxApiUrl:n,...a};const te=`${n}/api/webhooks/web-widget/${encodeURIComponent(e)}?host=${encodeURIComponent(window.location.hostname)}`;fetch(te).then(g=>g.json()).then(g=>{const w=g.data||{};w.enabled!==!1&&(window.$floatchat.widgetColor=w.widget_color||"#000000",w.widget_position&&(window.$floatchat.position=w.widget_position==="left"?"left":"right"),w.launcher_title&&(window.$floatchat.launcherTitle=w.launcher_title),!(window.floatchatSettings||{}).type&&w.widget_type&&(window.$floatchat.type=w.widget_type==="expanded_bubble"?"expanded_bubble":"standard"),i.createFrame({baseUrl:s,websiteToken:e,sessionKey:r,identity:window.$floatchat.identity,inboxApiUrl:window.$floatchat.inboxApiUrl}))}).catch(g=>console.error("Floatchat: failed to load widget config",g))},isOpen:!1,hasLoaded:!1,toggle(e){i.events.toggleBubble(e)},toggleBubbleVisibility(e){const t=document.querySelector(".woot--bubble-holder"),o=document.querySelector(".woot-widget-holder");e==="hide"?(c(o,"woot-widget--without-bubble"),c(t,"woot-hidden"),window.$floatchat&&(window.$floatchat.hideMessageBubble=!0)):e==="show"&&(m(t,"woot-hidden"),m(o,"woot-widget--without-bubble"),window.$floatchat&&(window.$floatchat.hideMessageBubble=!1))},setUser(e,t,o){if(!e||typeof e!="string")throw new Error("setUser: identifier must be a non-empty string");if(!o)throw new Error("setUser: identifierHash is required (HMAC-SHA256, server-side)");const n=window.$floatchat||{},s=`${n.inboxApiUrl}/api/webhooks/web-widget/${encodeURIComponent(n.websiteToken)}/identity-token`;fetch(s,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({identifier:e,identifier_hash:o,name:t&&t.name||null,email:t&&t.email||null,phone_number:t&&t.phone_number||null,avatar_url:t&&t.avatar_url||null,custom_attributes:t&&t.custom_attributes||null})}).then(a=>a.json()).then(a=>{const l=a.data&&a.data.widget_auth_token;l&&(window.$floatchat.identityToken=l,i.sendMessage("set-identity",{widget_auth_token:l}))}).catch(a=>console.error("Floatchat: setUser failed",a))},clearUser(){window.$floatchat&&(window.$floatchat.identityToken=null),i.sendMessage("clear-identity",{})},reset(){const e=window.$floatchat;if(!e)return;e.isOpen&&p({toggleValue:!1}),A(h(e.websiteToken));const t=C();f(h(e.websiteToken),t),e.sessionKey=t;const o=i.getAppFrame();o&&(o.src=i.getUrl({baseUrl:e.baseUrl,websiteToken:e.websiteToken,sessionKey:t,hostname:window.location.hostname,inboxApiUrl:e.inboxApiUrl}))}};return Object.defineProperty(y,"isOpen",{get:()=>!!(window.$floatchat&&window.$floatchat.isOpen),set:e=>{window.$floatchat&&(window.$floatchat.isOpen=e)}}),Object.defineProperty(y,"hasLoaded",{get:()=>!!(window.$floatchat&&window.$floatchat.hasLoaded)}),window.floatchatSDK=y,y})();
