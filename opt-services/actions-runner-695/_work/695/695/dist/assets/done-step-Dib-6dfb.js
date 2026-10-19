import{a5 as p,ah as m,r as h,j as e,$ as b,a0 as y,B as u}from"./index-DJj_OByC.js";import{u as f}from"./wizard-context-D96TXoIj.js";const w=()=>{var i;const d=p(),{inboxId:s}=m(),{createdInbox:t,resetDraft:l}=f(),[c,n]=h.useState(!1),o=(t==null?void 0:t.name)||(s&&s!=="new"?`Inbox #${s}`:"Your inbox"),a=(t==null?void 0:t.channelType)==="website"?(i=t==null?void 0:t.channelData)==null?void 0:i.websiteToken:void 0,x=typeof window<"u"?window.location.origin:"",r=a?`<script>
  (function(d,t) {
    var BASE_URL="${x}";
    var g=d.createElement(t),s=d.getElementsByTagName(t)[0];
    g.src=BASE_URL+"/packs/js/sdk.js";
    g.async = true;
    s.parentNode.insertBefore(g,s);
    g.onload=function(){
      window.floatchatSDK.run({
        websiteToken: '${a}',
        baseUrl: BASE_URL
      })
    }
  })(document,"script");
<\/script>`:"",g=()=>{r&&navigator.clipboard.writeText(r).then(()=>{n(!0),setTimeout(()=>n(!1),2e3)})};return e.jsxs("div",{className:"flex min-h-0 flex-1 flex-col",children:[e.jsx("div",{className:"flex flex-1 flex-col gap-4 overflow-y-auto p-6",children:a?e.jsxs(e.Fragment,{children:[e.jsx("div",{className:"text-base font-bold text-gray-950 dark:text-white",children:"Voilà! Your Inbox is ready!"}),e.jsx("p",{className:"text-sm text-gray-500",children:"Paste this before the closing </body> tag of any page you want this widget on."}),e.jsxs("div",{className:"flex items-start gap-2 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800",children:[e.jsx("code",{className:"flex-1 overflow-x-auto whitespace-pre text-xs text-gray-700 dark:text-gray-200",children:r}),e.jsx("button",{type:"button",onClick:g,className:"shrink-0 text-gray-500 hover:text-primary dark:text-gray-400 dark:hover:text-primary",title:"Copy",children:c?e.jsx(b,{className:"size-4 text-green-600"}):e.jsx(y,{className:"size-4"})})]}),e.jsxs("div",{className:"rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-700 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300",children:["This website inbox is live. ",o," has been added to your Channels → Inboxes list."]})]}):e.jsxs(e.Fragment,{children:[e.jsx("div",{className:"text-base font-bold text-gray-950 dark:text-white",children:"Voilà! You're all set"}),e.jsxs("p",{className:"text-sm text-gray-500",children:[o," has been added to your Channels → Inboxes list."]})]})}),e.jsx("div",{className:"flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-gray-700",children:e.jsx(u,{type:"button",variant:"primary",onClick:()=>{l(),d("/channels")},children:"All Setup Done"})})]})};export{w as default};
