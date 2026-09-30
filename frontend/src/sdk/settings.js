// Trimmed from Floatchat-web-app: app/javascript/sdk/settingsHelper.js
export const BUBBLE_DESIGN = ['standard', 'expanded_bubble'];

export const getBubbleView = type =>
  BUBBLE_DESIGN.includes(type) ? type : BUBBLE_DESIGN[0];

export const isExpandedView = type => type === 'expanded_bubble';

export const getSettings = () => {
  const s = window.floatchatSettings || {};
  return {
    position: s.position === 'left' ? 'left' : 'right',
    type: getBubbleView(s.type),
    launcherTitle: s.launcherTitle || '',
    hideMessageBubble: s.hideMessageBubble || false,
  };
};
