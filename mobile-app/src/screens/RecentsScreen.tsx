import React, {useCallback, useEffect, useState} from 'react';
import {FlatList, RefreshControl} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {CallLogRow, fetchCallLogs} from '@/api/resources';
import {readSipCredentials} from '@/api/auth';
import {useApp} from '@/state/AppState';
import {Avatar, Empty, Failed, Loading, Row, ScreenTitle} from '@/ui/components';
import {colors} from '@/ui/theme';
import {duration, initialsOf, prettyNumber, shortWhen} from '@/utils/format';

export default function RecentsScreen() {
  const {user, placeCall} = useApp();
  const [rows, setRows] = useState<CallLogRow[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const domain = readSipCredentials(user)?.domain ?? '';

  const load = useCallback(async () => {
    if (!domain) {
      setError('Your account has no phone domain yet, so there is no call history to show.');
      setRows([]);
      return;
    }
    try {
      setError('');
      setRows(await fetchCallLogs(domain));
    } catch {
      setError('Could not load your recent calls. Check your connection and try again.');
    }
  }, [domain]);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  if (rows === null && !error) {
    return <Loading />;
  }
  if (error && !rows?.length) {
    return <Failed message={error} onRetry={load} />;
  }

  return (
    <SafeAreaView style={{flex: 1, backgroundColor: colors.bg}} edges={['top']}>
      <ScreenTitle title="Recents" />
      <FlatList
        data={rows ?? []}
        keyExtractor={(item, index) => String(item.uuid ?? index)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        ListEmptyComponent={
          <Empty title="No calls yet" hint="Calls you make and receive will be listed here." />
        }
        renderItem={({item}) => {
          const other =
            String(item.direction ?? '').toLowerCase() === 'outbound'
              ? item.destination_number
              : item.caller_id_number;
          const name = item.caller_id_name || '';
          const missed = (item.billsec ?? 0) === 0;
          return (
            <Row
              left={<Avatar label={initialsOf(name, other)} />}
              title={name || prettyNumber(other)}
              subtitle={`${missed ? 'Missed' : duration(item.billsec)} · ${prettyNumber(other)}`}
              meta={shortWhen(item.start_stamp)}
              onPress={() => other && placeCall(String(other), name || undefined)}
            />
          );
        }}
      />
    </SafeAreaView>
  );
}
