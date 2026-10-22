import{K as s,qA as c}from"./index-BfXi0kTb.js";/**
 * @license lucide-react v0.513.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const o=[["path",{d:"M10.268 21a2 2 0 0 0 3.464 0",key:"vwvbt9"}],["path",{d:"M22 8c0-2.3-.8-4.3-2-6",key:"5bb3ad"}],["path",{d:"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326",key:"11g9vi"}],["path",{d:"M4 2C2.8 3.7 2 5.7 2 8",key:"tap9e0"}]],h=s("bell-ring",o),l=3e3,m=e=>{var r,n;const i=String(((r=e.ringRecord)==null?void 0:r.campaignId)||"").trim(),a=String(((n=e.ringRecord)==null?void 0:n.contact)||"").trim(),t=String(e.sipContact||"").trim();return i?e.ownsRing?e.ownedForMs<l?{claim:!1,why:"just became the owner; waiting to be sure"}:!e.isRegistered||!t?{claim:!1,why:"this window is not registered for calls"}:e.hasLiveCall?{claim:!1,why:"a call is up in this window"}:a&&c(a,t)?{claim:!1,why:"the ring already points here"}:{claim:!0,campaignId:i}:{claim:!1,why:"another window is the elected owner"}:{claim:!1,why:"no campaign is joined in this browser"}};export{h as B,m as d};
