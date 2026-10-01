// Ported/trimmed from Floatchat-web-app: app/javascript/sdk/bubbleHelpers.js
import { addClasses, removeClasses, toggleClass } from './dom';
import { isExpandedView } from './settings';
import { BUBBLE_ICON_VIEWBOX, getBubbleIconLayers } from './bubble-icon';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const body = document.getElementsByTagName('body')[0];
export const widgetHolder = document.createElement('div');
export const bubbleHolder = document.createElement('div');
export const chatBubble = document.createElement('button');
export const closeBubble = document.createElement('button');
export const notificationBubble = document.createElement('span');

const createSvgElement = (tag, attrs = {}) => {
  const el = document.createElementNS(SVG_NS, tag);
  Object.entries(attrs).forEach(([k, v]) => el.setAttributeNS(null, k, v));
  return el;
};

const appendSvgLayer = (parent, layer) => {
  const el = createSvgElement(layer.tag, layer.attrs || {});
  (layer.children || []).forEach(child => appendSvgLayer(el, child));
  parent.appendChild(el);
};

// #RRGGBB / #RGB -> true when the color is light enough to need a dark X icon.
export const isWidgetColorLighter = hex => {
  let c = (hex || '#000000').replace('#', '');
  if (c.length === 3) c = c.split('').map(x => x + x).join('');
  const r = parseInt(c.slice(0, 2), 16) || 0;
  const g = parseInt(c.slice(2, 4), 16) || 0;
  const b = parseInt(c.slice(4, 6), 16) || 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.75;
};

export const setBubbleText = text => {
  const node = document.getElementById('woot-widget--expanded__text');
  if (node) node.innerText = text;
};

export const createBubbleIcon = ({ className, target, widgetColor, type, position }) => {
  let bubbleClassName = `${className} woot-elements--${position}`;

  const icon = createSvgElement('svg', {
    id: 'woot-widget-bubble-icon',
    width: '60',
    height: '60',
    viewBox: BUBBLE_ICON_VIEWBOX,
    fill: 'none',
  });
  icon.setAttribute('xmlns', SVG_NS);
  getBubbleIconLayers(widgetColor).forEach(layer => appendSvgLayer(icon, layer));
  target.appendChild(icon);

  if (isExpandedView(type)) {
    const textNode = document.createElement('div');
    textNode.id = 'woot-widget--expanded__text';
    textNode.innerText = '';
    target.appendChild(textNode);
    bubbleClassName += ' woot-widget--expanded';
  }

  target.className = bubbleClassName;
  target.title = 'Open chat window';
  return target;
};

export const createBubbleHolder = hideMessageBubble => {
  if (hideMessageBubble) addClasses(bubbleHolder, 'woot-hidden');
  addClasses(bubbleHolder, 'woot--bubble-holder');
  bubbleHolder.id = 'cw-bubble-holder';
  body.appendChild(bubbleHolder);
};

// Set by index.js so the bubble can flip state + notify the iframe.
let onToggle = () => {};
export const setBubbleToggleHandler = fn => { onToggle = fn; };

export const onBubbleClick = (props = {}) => {
  const { toggleValue } = props;
  const sdk = window.floatchatSDK || {};
  const isOpen = !!sdk.isOpen;
  if (isOpen === toggleValue) return;

  const newIsOpen = toggleValue === undefined ? !isOpen : toggleValue;
  if (window.floatchatSDK) window.floatchatSDK.isOpen = newIsOpen;

  toggleClass(chatBubble, 'woot--hide');
  toggleClass(closeBubble, 'woot--hide');
  toggleClass(widgetHolder, 'woot--hide');

  onToggle(newIsOpen);
  if (!newIsOpen) chatBubble.focus();
};

export const onClickChatBubble = () => {
  bubbleHolder.addEventListener('click', () => onBubbleClick());
};

export const addUnreadClass = () => addClasses(document.querySelector('.woot-widget-holder'), 'has-unread-view');
export const removeUnreadClass = () => removeClasses(document.querySelector('.woot-widget-holder'), 'has-unread-view');
