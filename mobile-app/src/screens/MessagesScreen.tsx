import React, {useCallback, useEffect, useState} from 'react';
import {FlatList} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {SmsThread, fetchSmsThreads} from '@/api/resources';
import {Avatar, Banner, Empty, Failed, Loading, Row, ScreenTitle} from '@/ui/components';
import {colors} from '@/ui/theme';
import {initialsOf, prettyNumber, shortWhen} from '@/utils/format';

export default function MessagesScreen({navigation}: any) {
  const [rows, setRows] = useState<SmsThread[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      setRows(await fetchSmsThreads());
    } catch {
      setError('Could not load your messages. Check your connection and try again.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (rows === null && !error) {
    return <Loading />;
  }
  if (error && !rows?.length) {
    return <Failed message={error} onRetry={load} />;
  }

  return (
    <SafeAreaView style={{flex: 1, backgroundColor: colors.bg}} edges={['top']}>
      <ScreenTitle title="Messages" />
      {/* Honest about scope. Conversations an assistant could not finish are
          designed to land here, but that hand-over is not wired up yet, and a
          screen that implies otherwise is worse than one that admits it. */}
      <Banner text="Texts only for now. Conversations handed over by an assistant will appear here in a later version." />
      <FlatList
        data={rows ?? []}
        keyExtractor={(item, index) => String(item.uuid ?? index)}
        ListEmptyComponent={
          <Empty title="No messages" hint="Texts you send and receive will be listed here." />
        }
        renderItem={({item}) => (
          <Row
            left={<Avatar label={initialsOf(item.contact_name, item.contact_number)} />}
            title={item.contact_name || prettyNumber(item.contact_number)}
            subtitle={item.last_message || 'No messages yet'}
            meta={shortWhen(item.last_message_at)}
            onPress={() => navigation?.navigate?.('Conversation', {thread: item})}
          />
        )}
      />
    </SafeAreaView>
  );
}
