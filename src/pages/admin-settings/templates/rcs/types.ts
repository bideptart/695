/* Suggestion/card-button shape ported from the reference app's
 * SuggestionList.vue TYPE_DEFAULTS — same field names, so a template's
 * `content` JSON round-trips through both apps unchanged. Every
 * suggestion always carries `label` (the button text); everything else
 * is type-specific and gets reset (to TYPE_DEFAULTS[type]) whenever the
 * type dropdown changes — see suggestions-editor.tsx's handleTypeChange. */
export type RcsSuggestionType =
  | 'reply'
  | 'open_url'
  | 'dial'
  | 'calendar'
  | 'show_location'
  | 'request_location';

export interface IRcsSuggestion {
  type: RcsSuggestionType;
  label: string;
  /** reply: postback value. */
  value?: string;
  /** open_url */
  url?: string;
  /** open_url / dial: optional postback. */
  postback?: string;
  /** dial: E.164-ish, e.g. "+919876543210". */
  phoneNumber?: string;
  /** calendar: datetime-local strings. */
  startTime?: string;
  endTime?: string;
  title?: string;
  description?: string;
  /** show_location */
  latitude?: string;
  longitude?: string;
  locationLabel?: string;
}

export interface IRcsCard {
  media_url?: string;
  media_type?: 'image' | 'video';
  title?: string;
  description?: string;
  suggestions?: IRcsSuggestion[];
}

export const SUGGESTION_TYPE_OPTIONS: { label: string; value: RcsSuggestionType }[] = [
  { label: 'Reply', value: 'reply' },
  { label: 'Open URL', value: 'open_url' },
  { label: 'Dial phone', value: 'dial' },
  { label: 'Create calendar event', value: 'calendar' },
  { label: 'Show location', value: 'show_location' },
  { label: 'Request location', value: 'request_location' },
];

export const SUGGESTION_TYPE_DEFAULTS: Record<RcsSuggestionType, Partial<IRcsSuggestion>> = {
  reply: { value: '' },
  open_url: { url: '', postback: '' },
  dial: { phoneNumber: '', postback: '' },
  calendar: { startTime: '', endTime: '', title: '', description: '' },
  show_location: { latitude: '', longitude: '', locationLabel: '' },
  request_location: {},
};

export const CARD_WIDTH_OPTIONS = [
  { label: 'Small', value: 'SMALL' },
  { label: 'Medium', value: 'MEDIUM' },
  { label: 'Large', value: 'LARGE' },
];

export const IMAGE_HEIGHT_OPTIONS = [
  { label: 'Short', value: 'SHORT' },
  { label: 'Medium', value: 'MEDIUM' },
  { label: 'Tall', value: 'TALL' },
];

export const MAX_TEXT_SUGGESTIONS = 11;
export const MAX_CARD_BUTTONS = 4;
export const MAX_CAROUSEL_CARDS = 10;

export const TEMPLATE_TYPE_META: Record<string, { label: string; icon: string; iconClass: string }> = {
  text: { label: 'Text', icon: 'MessageStrokIcon', iconClass: 'bg-blue-500' },
  rich_card: { label: 'Rich Card', icon: 'ImageLine', iconClass: 'bg-emerald-500' },
  carousel: { label: 'Carousel', icon: 'VideoLine', iconClass: 'bg-purple-500' },
};

export const emptySuggestion = (): IRcsSuggestion => ({ type: 'reply', label: '', value: '' });

export const emptyCard = (): IRcsCard => ({
  media_url: '',
  media_type: 'image',
  title: '',
  description: '',
  suggestions: [],
});
