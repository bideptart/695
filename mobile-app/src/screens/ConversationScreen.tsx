import React, {useCallback, useMemo, useState} from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {SmsMessage, sendSms} from '@/api/resources';
import {Empty} from '@/ui/components';
import {colors, radius, spacing, type} from '@/ui/theme';
import {prettyNumber, shortWhen} from '@/utils/format';

export default function ConversationScreen({route}: any) {
  const thread = useMemo(() => route?.params?.thread ?? {}, [route?.params?.thread]);
  const [messages, setMessages] = useState<SmsMessage[]>(thread.messages ?? []);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const send = useCallback(async () => {
    const body = draft.trim();
    if (!body || !thread.contact_number) {
      return;
    }
    setSending(true);
    setError('');
    /* Show it straight away. A text that appears only after the round trip
       feels broken on a slow connection, and people send it twice. */
    const optimistic: SmsMessage = {
      uuid: `local-${Date.now()}`,
      body,
      direction: 'outbound',
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, optimistic]);
    setDraft('');
    try {
      await sendSms(String(thread.did ?? ''), String(thread.contact_number), body);
    } catch {
      setMessages(prev => prev.filter(m => m.uuid !== optimistic.uuid));
      setDraft(body);
      setError('That message was not sent. Tap send to try again.');
    } finally {
      setSending(false);
    }
  }, [draft, thread]);

  return (
    <SafeAreaView style={{flex: 1, backgroundColor: colors.bg}} edges={['bottom']}>
      <KeyboardAvoidingView
        style={{flex: 1}}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={90}>
        <FlatList
          data={messages}
          keyExtractor={(item, index) => String(item.uuid ?? index)}
          contentContainerStyle={{padding: spacing.lg, flexGrow: 1}}
          ListEmptyComponent={
            <Empty
              title="No messages yet"
              hint={`Start the conversation with ${prettyNumber(thread.contact_number)}.`}
            />
          }
          renderItem={({item}) => {
            const mine = String(item.direction ?? '').toLowerCase() === 'outbound';
            return (
              <View style={[styles.bubbleRow, mine ? styles.mineRow : styles.theirsRow]}>
                <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                  <Text style={type.body}>{item.body}</Text>
                  <Text style={styles.when}>{shortWhen(item.created_at)}</Text>
                </View>
              </View>
            );
          }}
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.composer}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="Message"
            placeholderTextColor={colors.textFaint}
            multiline
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={!draft.trim() || sending}
            onPress={send}
            style={[styles.send, {opacity: !draft.trim() || sending ? 0.4 : 1}]}>
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  bubbleRow: {flexDirection: 'row', marginBottom: spacing.sm},
  mineRow: {justifyContent: 'flex-end'},
  theirsRow: {justifyContent: 'flex-start'},
  bubble: {maxWidth: '80%', padding: spacing.md, borderRadius: radius.md},
  mine: {backgroundColor: colors.accentWash, borderBottomRightRadius: 2, borderWidth: 1, borderColor: colors.accentEdge},
  theirs: {backgroundColor: colors.surface, borderBottomLeftRadius: 2, borderWidth: 1, borderColor: colors.line},
  when: {...type.tiny, marginTop: 4, textAlign: 'right'},
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    padding: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  send: {
    height: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendText: {color: colors.onAccent, fontWeight: '600'},
  error: {color: colors.crit, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, fontSize: 13},
});
