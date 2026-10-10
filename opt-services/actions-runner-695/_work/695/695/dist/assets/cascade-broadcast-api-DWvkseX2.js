import{K as e}from"./index-CKd6aCpn.js";import{i as c}from"./inbox-axios-U9VPIUvr.js";/**
 * @license lucide-react v0.513.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const p=[["path",{d:"M4.9 19.1C1 15.2 1 8.8 4.9 4.9",key:"1vaf9d"}],["path",{d:"M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5",key:"u1ii0m"}],["circle",{cx:"12",cy:"12",r:"2",key:"1c9p78"}],["path",{d:"M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5",key:"1j5fej"}],["path",{d:"M19.1 4.9C23 8.8 23 15.1 19.1 19",key:"10b0cb"}]],n=e("radio",p),d=a=>c.get("/api/cascade_campaigns",{params:a}),o=a=>c.get(`/api/cascade_campaigns/${a}`),m=a=>c.post("/api/cascade_campaigns",{cascade_campaign:a}),g=(a,s)=>c.patch(`/api/cascade_campaigns/${a}`,{cascade_campaign:s}),C=a=>c.delete(`/api/cascade_campaigns/${a}`),r=(a,s=!1)=>c.post(`/api/cascade_campaigns/${a}/start`,{force_start:s}),_=a=>c.post(`/api/cascade_campaigns/${a}/cancel`),u=a=>c.post(`/api/cascade_campaigns/${a}/pause`),l=a=>c.post(`/api/cascade_campaigns/${a}/resume`);export{n as R,m as a,o as b,_ as c,C as d,d as g,u as p,l as r,r as s,g as u};
