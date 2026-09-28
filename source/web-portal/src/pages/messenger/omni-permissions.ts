const OMNI_ACCESS_KEY_BY_TYPE = {
  whatsapp: 'WHATSAPP',
  facebook: 'FACEBOOK',
  messenger: 'FACEBOOK',
  instagram: 'INSTAGRAM',
  telegram: 'TELEGRAM',
  viber: 'VIBER',
} as const;

export const normalizeOmniType = (type?: string) => String(type || '').toLowerCase();

export const canUseOmniChannel = (omniFeature: any, channelType?: string) => {
  const normalizedType = normalizeOmniType(channelType);
  const accessKey = OMNI_ACCESS_KEY_BY_TYPE[normalizedType as keyof typeof OMNI_ACCESS_KEY_BY_TYPE];

  if (!accessKey) return false;
  if (!omniFeature?.IS_SHOW || !omniFeature?.action?.view) return false;

  return Boolean(omniFeature?.access?.[accessKey]);
};

export const getAllowedOmniChannels = (omniFeature: any, channels: any[] = []) => {
  return (channels || []).filter((channel: any) => canUseOmniChannel(omniFeature, channel?.type));
};

export const getOmniChannelLabel = (channel: any) => {
  const type = normalizeOmniType(channel?.type);
  const fallbackLabel = type ? `${type.charAt(0).toUpperCase()}${type.slice(1)}` : '';

  if (type === 'whatsapp') {
    return channel?.verified_name || channel?.name || channel?.omni_number || fallbackLabel;
  }

  return channel?.name || channel?.omni_number || fallbackLabel;
};

export const getOmniChannelSecondaryLabel = (channel: any) => {
  const type = normalizeOmniType(channel?.type);
  return type === 'whatsapp' || type === 'telegram' ? channel?.omni_number || '' : '';
};

export const getOmniChannelUnreadCount = (item: any, unreadOmniData: any): number => {
  const counts = Array.isArray(unreadOmniData?.omniChannelCounts)
    ? unreadOmniData?.omniChannelCounts
    : [];
  if (!counts?.length || !item) return 0;

  const itemCat = String(item?.type || '').toLowerCase();
  const category = counts.find((c: any) => {
    const cat = String(c?.channel_category || '').toLowerCase();
    if (cat === itemCat) return true;
    if (
      (itemCat.includes('facebook') || itemCat.includes('messenger')) &&
      (cat === 'facebook' || cat === 'messenger')
    )
      return true;
    return false;
  });

  if (!category || !Array.isArray(category?.senders)) return 0;

  const targets: string[] = [
    item?.number_app_id,
    item?.omni_number,
    item?.phone,
    item?.number,
    item?.username,
    item?.name,
    item?.id,
    item?.uuid,
    item?.page_id,
    item?.channel_id,
  ]
    .filter((val: any): val is string | number => Boolean(val))
    .map((val: string | number) => String(val).trim());

  const matched = category.senders.find((s: any) => {
    const from = String(s?.from || '').trim();
    const fromClean = from.replace(/\+/g, '');
    return targets.some((t: string) => t === from || t.replace(/\+/g, '') === fromClean);
  });

  return matched?.count || 0;
};

export const getOmniConversationUnreadCount = (
  item: any,
  unreadOmniData: any,
  channelCategory: string,
): number => {
  const counts = Array.isArray(unreadOmniData?.omniChannelCounts)
    ? unreadOmniData?.omniChannelCounts
    : [];
  if (!counts?.length || !item) {
    return item?.unreadCount || item?.unread_count || item?.metaData?.unreadCount || 0;
  }

  const catStr = String(channelCategory || '').toLowerCase();
  const category = counts.find((c: any) => {
    const cCat = String(c?.channel_category || '').toLowerCase();
    if (cCat === catStr) return true;
    if (
      (catStr.includes('facebook') || catStr.includes('messenger')) &&
      (cCat === 'facebook' || cCat === 'messenger')
    )
      return true;
    return false;
  });

  if (category && Array.isArray(category?.senders) && category.senders.length > 0) {
    const targets: string[] = [
      item?.didNumber,
      item?.chatId,
      item?.to,
      item?.from,
      item?.metaData?.didNumber,
      item?.metaData?.from,
      item?.metaData?.to,
      item?.metaData?.number,
      item?.toName,
    ]
      .filter((val: any): val is string | number => Boolean(val))
      .map((val: string | number) => String(val).trim());

    const matched = category.senders.find((s: any) => {
      const did = String(s?.didNumber || '').trim();
      if (!did) return false;
      const didClean = did.replace(/\+/g, '');

      return targets.some((t: string) => {
        const tClean = t.replace(/\+/g, '');
        return t === did || tClean === didClean;
      });
    });

    if (matched?.count) {
      return matched.count;
    }
  }

  return item?.unreadCount || item?.unread_count || item?.metaData?.unreadCount || 0;
};

export const markOmniChatRead = (item: any, markReadOmniChatFn: (p?: any) => void) => {
  if (!item || typeof markReadOmniChatFn !== 'function') return;
  const didNumber = item?.didNumber || item?.to || '';
  markReadOmniChatFn({ didNumber });
};
