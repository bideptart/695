import React, {useCallback, useEffect, useState} from 'react';
import {FlatList, Pressable, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {VoicemailRow, fetchVoicemail, voicemailAction} from '@/api/resources';
import {readSipCredentials} from '@/api/auth';
import {useApp} from '@/state/AppState';
import {Avatar, Empty, Failed, Loading, ScreenTitle} from '@/ui/components';
import {colors, radius, shadow, spacing, type} from '@/ui/theme';
import {duration, initialsOf, prettyNumber, shortWhen} from '@/utils/format';

export default function VoicemailScreen() {
  const {user, placeCall} = useApp();
  const [rows, setRows] = useState<VoicemailRow[] | null>(null);
  const [error, setError] = useState('');
  const [openUuid, setOpenUuid] = useState<string | null>(null);

  const creds = readSipCredentials(user);

  const load = useCallback(async () => {
    if (!creds) {
      setRows([]);
      setError('Your account has no phone extension yet, so there is no voicemail to show.');
      return;
    }
    try {
      setError('');
      setRows(await fetchVoicemail(creds.domain, creds.extension));
    } catch {
      setError('Could not load your voicemail. Check your connection and try again.');
    }
  }, [creds]);

  useEffect(() => {
    load();
  }, [load]);

  const remove = useCallback(
    async (uuid?: string) => {
      if (!uuid || !creds) {
        return;
      }
      setRows(prev => (prev ?? []).filter(r => r.uuid !== uuid));
      try {
        await voicemailAction('delete', creds.domain, creds.extension, uuid);
      } catch {
        /* Put it back rather than pretending it was deleted. */
        load();
      }
    },
    [creds, load],
  );

  if (rows === null && !error) {
    return <Loading />;
  }
  if (error && !rows?.length) {
    return <Failed message={error} onRetry={load} />;
  }

  return (
    <SafeAreaView style={{flex: 1, backgroundColor: colors.bg}} edges={['top']}>
      <ScreenTitle title="Voicemail" />
      <FlatList
        data={rows ?? []}
        keyExtractor={(item, index) => String(item.uuid ?? index)}
        ListEmptyComponent={
          <Empty title="No voicemail" hint="Messages people leave you will appear here." />
        }
        renderItem={({item}) => {
          const open = openUuid === item.uuid;
          const from = item.caller_id_name || prettyNumber(item.caller_id_number);
          return (
            <View style={styles.card}>
              <Pressable
                style={styles.cardHead}
                onPress={() => setOpenUuid(open ? null : String(item.uuid ?? ''))}>
                <Avatar label={initialsOf(item.caller_id_name, item.caller_id_number)} />
                <View style={{flex: 1}}>
                  <Text style={styles.from} numberOfLines={1}>
                    {from}
                  </Text>
                  <Text style={type.small}>
                    {shortWhen(item.created_at)} · {duration(item.duration)}
                  </Text>
                </View>
                {!item.listened ? <View style={styles.unread} /> : null}
              </Pressable>

              {open ? (
                <View style={styles.body}>
                  {/* The written version is the point of visual voicemail: it
                      is readable in a meeting, where audio is not. */}
                  <Text style={styles.transcript}>
                    {item.transcription?.trim() ||
                      'No written version is available for this message.'}
                  </Text>
                  <View style={styles.actions}>
                    <Pressable
                      style={styles.action}
                      onPress={() =>
                        item.caller_id_number && placeCall(String(item.caller_id_number))
                      }>
                      <Text style={styles.actionText}>Call back</Text>
                    </Pressable>
                    <Pressable style={styles.action} onPress={() => remove(item.uuid as string)}>
                      <Text style={[styles.actionText, {color: colors.crit}]}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: 'hidden',
    ...shadow.sm,
  },
  cardHead: {flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md},
  from: {fontSize: 16, color: colors.text, fontWeight: '500'},
  unread: {width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent},
  body: {paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: spacing.md},
  transcript: {...type.body, fontSize: 14, lineHeight: 20, color: colors.textDim},
  actions: {flexDirection: 'row', gap: spacing.sm},
  action: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceSunk,
  },
  actionText: {color: colors.text, fontWeight: '600', fontSize: 14},
});
