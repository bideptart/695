// Website footer script for a Captain chat inbox.

export type EmbedInbox = {
  id?: string | number;
  legacy_assistant_id?: string | null;
  widget_position?: string | null;
  widget_type?: string | null;
  launcher_title?: string | null;
};

export const buildEmbedSnippet = (inbox: EmbedInbox | null | undefined, origin: string) => {
  const token = inbox?.legacy_assistant_id || inbox?.id || '';
  const settings = {
    position: inbox?.widget_position === 'left' ? 'left' : 'right',
    type: inbox?.widget_type === 'expanded_bubble' ? 'expanded_bubble' : 'standard',
    launcherTitle: inbox?.launcher_title || '',
  };
  return `<script>
  window.floatchatSettings = ${JSON.stringify(settings)};
  (function(d,t) {
    var BASE_URL="${origin}";
    var g=d.createElement(t),s=d.getElementsByTagName(t)[0];
    g.src=BASE_URL+"/packs/js/sdk.js";
    g.async = true;
    s.parentNode.insertBefore(g,s);
    g.onload=function(){
      window.floatchatSDK.run({
        websiteToken: '${token}',
        baseUrl: BASE_URL
      })
    }
  })(document,"script");
</script>`;
};
