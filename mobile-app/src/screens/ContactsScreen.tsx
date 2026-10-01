import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {FlatList, StyleSheet, TextInput, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {ContactRow, fetchColleagues, fetchContacts} from '@/api/resources';
import {useApp} from '@/state/AppState';
import {Avatar, Empty, Failed, Loading, Row, ScreenTitle} from '@/ui/components';
import {colors, radius, spacing} from '@/ui/theme';
import {initialsOf, prettyNumber} from '@/utils/format';

const nameOf = (c: ContactRow): string =>
  (c.name as string) || [c.first_name, c.last_name].filter(Boolean).join(' ') || '';

const numberOf = (c: ContactRow): string =>
  String(c.extension || c.phone || c.phones?.[0]?.number || '');

export default function ContactsScreen() {
  const {placeCall} = useApp();
  const [rows, setRows] = useState<ContactRow[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      setError('');
      /* Colleagues and saved contacts are two different endpoints. Merging
         them here means one searchable list, which is what a person actually
         wants on a phone — they do not think in terms of which table someone
         is stored in. */
      const [people, contacts] = await Promise.all([
        fetchColleagues().catch(() => [] as ContactRow[]),
        fetchContacts().catch(() => [] as ContactRow[]),
      ]);
      setRows([...people, ...contacts]);
    } catch {
      setError('Could not load contacts. Check your connection and try again.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows ?? [];
    if (!q) {
      return list;
    }
    return list.filter(c => {
      const n = nameOf(c).toLowerCase();
      return n.includes(q) || numberOf(c).includes(q);
    });
  }, [rows, query]);

  if (rows === null && !error) {
    return <Loading />;
  }
  if (error && !rows?.length) {
    return <Failed message={error} onRetry={load} />;
  }

  return (
    <SafeAreaView style={{flex: 1, backgroundColor: colors.bg}} edges={['top']}>
      <ScreenTitle title="Contacts" />
      <View style={styles.searchWrap}>
        <TextInput
          style={styles.search}
          placeholder="Search name or number"
          placeholderTextColor={colors.textFaint}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
        />
      </View>
      <FlatList
        data={filtered}
        keyExtractor={(item, index) => String(item.uuid ?? index)}
        ListEmptyComponent={
          <Empty
            title={query ? 'Nobody matches that' : 'No contacts yet'}
            hint={query ? 'Try part of a name or number.' : undefined}
          />
        }
        renderItem={({item}) => {
          const name = nameOf(item);
          const number = numberOf(item);
          return (
            <Row
              left={<Avatar label={initialsOf(name, number)} />}
              title={name || prettyNumber(number)}
              subtitle={item.extension ? `Extension ${item.extension}` : prettyNumber(number)}
              onPress={() => number && placeCall(number, name || undefined)}
            />
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  searchWrap: {paddingHorizontal: spacing.lg, paddingBottom: spacing.md},
  search: {
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.text,
    paddingHorizontal: spacing.md,
  },
});
