import type { FC } from 'react';
import { Icon } from '@/assets/icons/icon';
import type { IRcsCard, IRcsSuggestion } from './types';

interface IRcsPreviewProps {
  brandName?: string;
  templateType: 'text' | 'rich_card' | 'carousel';
  message?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
  title?: string;
  description?: string;
  suggestions?: IRcsSuggestion[];
  cards?: IRcsCard[];
  cardWidth?: 'SMALL' | 'MEDIUM' | 'LARGE';
  imageHeight?: 'SHORT' | 'MEDIUM' | 'TALL';
}

// Exact px values the reference builder uses (RcsBuilder.vue widthMap/heightMap)
// so a card visibly resizes when Card width / Image height is changed.
const WIDTH_MAP: Record<string, number> = { SMALL: 150, MEDIUM: 205, LARGE: 244 };
const HEIGHT_MAP: Record<string, number> = { SHORT: 70, MEDIUM: 110, TALL: 165 };

const SuggestionChips: FC<{ suggestions?: IRcsSuggestion[] }> = ({ suggestions }) => {
  const list = (suggestions || []).filter((s) => s.label?.trim());
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {list.map((s, i) => (
        <span
          key={i}
          className="px-2.5 py-1 rounded-full border border-primary/30 text-primary text-xs font-medium bg-white"
        >
          {s.type === 'open_url' && '🔗 '}
          {s.type === 'dial' && '📞 '}
          {s.type === 'calendar' && '📅 '}
          {s.type === 'show_location' && '📍 '}
          {s.type === 'request_location' && '📍 '}
          {s.label}
        </span>
      ))}
    </div>
  );
};

const MediaBox: FC<{ mediaUrl?: string; mediaType?: 'image' | 'video'; heightPx?: number }> = ({
  mediaUrl,
  mediaType,
  heightPx = 110,
}) => {
  if (!mediaUrl) {
    return (
      <div
        className="w-full flex items-center justify-center bg-gray-200 dark:bg-muted"
        style={{ height: heightPx }}
      >
        <Icon name="ImageLine" className="w-6 h-6 text-gray-400" />
      </div>
    );
  }
  if (mediaType === 'video') {
    return (
      <video
        src={mediaUrl}
        className="w-full object-contain bg-gray-200 dark:bg-muted"
        style={{ height: heightPx }}
        muted
        controls
      />
    );
  }
  return (
    <img
      src={mediaUrl}
      alt=""
      className="w-full object-contain bg-gray-200 dark:bg-muted"
      style={{ height: heightPx }}
    />
  );
};

const RcsPreview: FC<IRcsPreviewProps> = ({
  brandName,
  templateType,
  message,
  mediaUrl,
  mediaType,
  title,
  description,
  suggestions,
  cards,
  cardWidth = 'MEDIUM',
  imageHeight = 'MEDIUM',
}) => {
  const cardWidthPx = WIDTH_MAP[cardWidth] || WIDTH_MAP.MEDIUM;
  const imageHeightPx = HEIGHT_MAP[imageHeight] || HEIGHT_MAP.MEDIUM;

  return (
    <div className="flex flex-col items-center gap-2">
      <p className="text-xs font-medium tracking-wide text-gray-400 uppercase">Preview</p>
      <div className="w-full max-w-[280px] rounded-2xl border-2 border-primary/60 bg-gray-100 shadow-sm overflow-hidden">
        <div className="flex items-center gap-2 px-3 py-2.5 bg-white border-b border-gray-100">
          <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Icon name="MessageStrokIcon" className="w-4 h-4" />
          </div>
          <span className="text-sm font-semibold text-gray-900">{brandName || 'Your Brand'}</span>
        </div>

        <div className="p-3 min-h-[140px]">
          {templateType === 'text' && (
            <div className="rounded-2xl bg-white shadow-sm px-3 py-2.5 max-w-[90%]">
              {message ? (
                <p className="text-sm text-gray-900 whitespace-pre-wrap">{message}</p>
              ) : (
                <p className="text-sm text-gray-400">Your message preview will appear here.</p>
              )}
              <SuggestionChips suggestions={suggestions} />
            </div>
          )}

          {templateType === 'rich_card' && (
            <div
              className="rounded-lg bg-white shadow-sm overflow-hidden"
              style={{ width: cardWidthPx, maxWidth: '100%' }}
            >
              <MediaBox mediaUrl={mediaUrl} mediaType={mediaType} heightPx={imageHeightPx} />
              <div className="p-3">
                <p className="text-sm font-semibold text-gray-900">{title || 'Card title'}</p>
                <p className="text-xs text-gray-500 mt-0.5">{description || 'Card description goes here.'}</p>
                <SuggestionChips suggestions={suggestions} />
              </div>
            </div>
          )}

          {templateType === 'carousel' && (
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
              {(cards && cards.length ? cards : [{}]).map((card, i) => (
                <div
                  key={i}
                  className="shrink-0 rounded-lg bg-white shadow-sm overflow-hidden border border-gray-100"
                  style={{ width: cardWidthPx }}
                >
                  <MediaBox mediaUrl={card.media_url} mediaType={card.media_type} heightPx={imageHeightPx} />
                  <div className="p-2">
                    <p className="text-xs font-semibold text-gray-900 line-clamp-1">{card.title || 'Card title'}</p>
                    <p className="text-[11px] text-gray-500 line-clamp-2">{card.description || 'Description'}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default RcsPreview;

// Flat, non-phone-frame card used by the read-only "View template" dialog
// (index.tsx) — the reference app's view dialog does not reuse its
// builder's phone-mockup live preview; it's a plain bordered card with a
// fixed-height, object-cover image area and suggestions as full-width
// divided rows rather than chips.
interface IRcsDetailCardProps {
  mediaUrl?: string | null;
  mediaType?: 'image' | 'video' | null;
  title?: string;
  description?: string;
  fallbackTitle: string;
  suggestions?: IRcsSuggestion[];
  className?: string;
}

export const RcsDetailCard: FC<IRcsDetailCardProps> = ({
  mediaUrl,
  mediaType,
  title,
  description,
  fallbackTitle,
  suggestions,
  className = '',
}) => (
  <div className={`overflow-hidden rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card ${className}`}>
    <div className="grid h-40 place-items-center overflow-hidden bg-gray-100 dark:bg-muted text-gray-400">
      {mediaUrl ? (
        mediaType === 'video' ? (
          <video src={mediaUrl} className="w-full h-full object-cover" muted controls />
        ) : (
          <img src={mediaUrl} alt="" className="w-full h-full object-cover" />
        )
      ) : (
        <Icon name="ImageLine" className="w-8 h-8" />
      )}
    </div>
    <div className="p-4">
      <p className="text-sm font-semibold text-gray-900 dark:text-foreground">{title || fallbackTitle}</p>
      {description && (
        <p className="mt-1 text-xs text-gray-500 dark:text-muted-foreground whitespace-pre-line">{description}</p>
      )}
    </div>
    {(suggestions || [])
      .filter((s) => s.label?.trim())
      .map((s, i) => (
        <div
          key={i}
          className="px-4 py-2.5 text-sm font-medium text-center border-t border-gray-100 dark:border-border text-primary"
        >
          {s.label}
        </div>
      ))}
  </div>
);

interface IRcsTemplateContentPreviewCard {
  media_url?: string | null;
  media_type?: 'image' | 'video' | null;
  title?: string;
  description?: string;
  suggestions?: IRcsSuggestion[];
}

interface IRcsTemplateContentPreviewProps {
  templateType: 'text' | 'rich_card' | 'carousel';
  content: {
    message?: string;
    suggestions?: IRcsSuggestion[];
    media_url?: string | null;
    media_type?: 'image' | 'video' | null;
    title?: string;
    description?: string;
    cards?: IRcsTemplateContentPreviewCard[];
  };
  /** RcsDetailCard's own title fallback when a card has none. */
  fallbackName: string;
}

// Read-only rendering of a template's `content` by type — shared by the
// Templates page's own "view template" dialog (index.tsx), Send RCS's
// "Message" box (send-rcs-view.tsx), and the Scheduled tab's "Edit" dialog
// (schedule-tab.tsx) so all three show a template exactly the same way
// instead of drifting apart.
export const RcsTemplateContentPreview: FC<IRcsTemplateContentPreviewProps> = ({ templateType, content, fallbackName }) => {
  if (templateType === 'text') {
    return (
      <div className="rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card p-4">
        <p className="text-sm text-gray-900 dark:text-foreground whitespace-pre-wrap">{content.message || '—'}</p>
        {(content.suggestions || [])
          .filter((s) => s.label?.trim())
          .map((s, i) => (
            <div key={i} className="mt-2 pt-2 border-t border-gray-100 dark:border-border text-sm font-medium text-center text-primary">
              {s.label}
            </div>
          ))}
      </div>
    );
  }

  if (templateType === 'rich_card') {
    return (
      <RcsDetailCard
        mediaUrl={content.media_url}
        mediaType={content.media_type}
        title={content.title}
        description={content.description}
        fallbackTitle={fallbackName}
        suggestions={content.suggestions}
      />
    );
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
      {(content.cards || []).map((card, i) => (
        <RcsDetailCard
          key={i}
          className="w-48 shrink-0"
          mediaUrl={card.media_url}
          mediaType={card.media_type}
          title={card.title}
          description={card.description}
          fallbackTitle={fallbackName}
          suggestions={card.suggestions}
        />
      ))}
    </div>
  );
};
