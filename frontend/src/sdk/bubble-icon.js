// Ported from Floatchat-web-app: app/javascript/shared/constants/widgetBubbleIcon.js
// The layered "speech bubble" launcher icon. The `brand` fill is replaced with the
// inbox's configured widget color at build time of the <svg>.

export const BUBBLE_ICON_VIEWBOX = '0 0 20.46 20.46';

const BRAND_FILL = 'brand';

const BUBBLE_ICON_LAYER_TEMPLATE = [
  { tag: 'circle', attrs: { cx: '10.23', cy: '10.23', r: '10.23', fill: BRAND_FILL } },
  { tag: 'circle', attrs: { cx: '10.46', cy: '10.06', r: '6.22', fill: '#7f9bbc' } },
  { tag: 'circle', attrs: { cx: '10.23', cy: '9.87', r: '6.22', fill: '#FFFFFF' } },
  {
    tag: 'path',
    attrs: {
      fill: '#FFFFFF',
      d: 'M5.8,14.23l-.71,2.21s-.08.42.42.37c.4-.19,2.32-1.21,2.32-1.21',
    },
  },
  {
    tag: 'path',
    attrs: {
      fill: '#7f9bbc',
      d: 'M7.51,12.31s-.03-.23.28-.18c.24.13.64,1.33,2.62,1.33,1.83-.12,2.32-1.29,2.32-1.29,0,0,.36-.14.35.18s-1.18,1.48-2.7,1.48c-2.03.05-2.87-1.5-2.87-1.5Z',
    },
  },
  {
    tag: 'path',
    attrs: {
      fill: BRAND_FILL,
      d: 'M7.45,12.2s-.03-.23.28-.18c.24.13.64,1.33,2.62,1.33,1.83-.12,2.32-1.29,2.32-1.29,0,0,.36-.14.35.18s-1.18,1.48-2.7,1.48c-2.03.05-2.87-1.5-2.87-1.5Z',
    },
  },
];

const resolveLayerFills = (layer, widgetColor) => {
  const attrs = { ...layer.attrs };
  if (attrs.fill === BRAND_FILL) attrs.fill = widgetColor;
  return { ...layer, attrs };
};

export const getBubbleIconLayers = (widgetColor = '#000000') => {
  const color = (widgetColor && widgetColor.trim()) || '#000000';
  return BUBBLE_ICON_LAYER_TEMPLATE.map(layer => resolveLayerFills(layer, color));
};
