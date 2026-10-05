import { useCallback, useEffect, useState } from 'react';
import {
  NOTIFICATION_PREFS_EVENT,
  NOTIFICATION_PREFS_STORAGE_KEY,
  readNotificationPrefs,
  updateNotificationPrefs,
  type NotificationPrefs,
} from '@/lib/notification-prefs';

/**
 * This browser's pop-up and sound choices, kept current.
 *
 * Re-reads when this tab writes them (NOTIFICATION_PREFS_EVENT) and when
 * another tab of the same browser does (the `storage` event), so two open tabs
 * never disagree about whether the ringer is muted.
 */
export const useNotificationPrefs = () => {
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => readNotificationPrefs());

  useEffect(() => {
    const reread = () => setPrefs(readNotificationPrefs());
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === NOTIFICATION_PREFS_STORAGE_KEY) reread();
    };
    window.addEventListener(NOTIFICATION_PREFS_EVENT, reread);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(NOTIFICATION_PREFS_EVENT, reread);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = useCallback((change: (current: NotificationPrefs) => NotificationPrefs) => {
    setPrefs(updateNotificationPrefs(change));
  }, []);

  return { prefs, update };
};

export default useNotificationPrefs;
