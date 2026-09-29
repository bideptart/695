import React, {useCallback, useState} from 'react';
import {Alert, ScrollView, StyleSheet, Switch, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {readSipCredentials} from '@/api/auth';
import {updateStatus} from '@/api/resources';
import {useApp} from '@/state/AppState';
import {Avatar, Banner, Button, ScreenTitle} from '@/ui/components';
import {colors, radius, shadow, spacing, type} from '@/ui/theme';
import {initialsOf} from '@/utils/format';

export default function MeScreen() {
  const {user, signOut, sipStatus, sipDetail, canBeWoken} = useApp();
  const [dnd, setDnd] = useState(false);
  const [saving, setSaving] = useState(false);

  const creds = readSipCredentials(user);
  const name =
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') || String(user?.email ?? '');

  const toggleDnd = useCallback(
    async (next: boolean) => {
      setDnd(next);
      setSaving(true);
      try {
        await updateStatus(next ? 'dnd' : 'online');
      } catch {
        setDnd(!next);
        Alert.alert(
          'Could not change your status',
          'Your status is unchanged. Check your connection and try again.',
        );
      } finally {
        setSaving(false);
      }
    },
    [],
  );

  const connection =
    sipStatus === 'registered'
      ? 'Connected. You can make and receive calls.'
      : sipStatus === 'failed'
        ? `Not connected${sipDetail ? `: ${sipDetail}` : ''}.`
        : 'Connecting…';

  return (
    <SafeAreaView style={{flex: 1, backgroundColor: colors.bg}} edges={['top']}>
      <ScreenTitle title="Me" />
      <ScrollView contentContainerStyle={{paddingBottom: spacing.xxl}}>
        <View style={styles.identity}>
          <Avatar label={initialsOf(name, user?.email as string)} tint={colors.accentWash} />
          <View style={{flex: 1}}>
            <Text style={type.h2} numberOfLines={1}>
              {name || 'Signed in'}
            </Text>
            <Text style={type.small} numberOfLines={1}>
              {creds ? `Extension ${creds.extension}` : 'No extension assigned'}
            </Text>
          </View>
        </View>

        {/* Honesty about what actually works, rather than a screen that looks
            fine while the phone silently cannot ring. */}
        {!canBeWoken ? (
          <Banner
            tone="red"
            text="This phone cannot ring while the app is closed, because notifications are switched off for it. Turn notifications on in your phone's settings to receive calls."
          />
        ) : null}

        <Section title="Connection">
          <Text style={[type.small, {paddingHorizontal: spacing.lg}]}>{connection}</Text>
        </Section>

        <Section title="Availability">
          <View style={styles.settingRow}>
            <View style={{flex: 1}}>
              <Text style={type.body}>Do not disturb</Text>
              <Text style={type.small}>Incoming calls go straight to voicemail.</Text>
            </View>
            <Switch
              value={dnd}
              disabled={saving}
              onValueChange={toggleDnd}
              trackColor={{true: colors.accent, false: colors.line}}
            />
          </View>
        </Section>

        <Section title="Settings on the website">
          <Text style={[type.small, {paddingHorizontal: spacing.lg}]}>
            Call routing, queues, numbers, billing and assistant setup are managed on the website.
            They are deliberately not on the phone.
          </Text>
        </Section>

        <View style={{padding: spacing.lg}}>
          <Button label="Sign out" tone="quiet" onPress={() => signOut()} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const Section = ({title, children}: {title: string; children: React.ReactNode}) => (
  <View style={styles.section}>
    <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text>
    {children}
  </View>
);

const styles = StyleSheet.create({
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  section: {paddingTop: spacing.lg},
  sectionTitle: {
    ...type.tiny,
    letterSpacing: 1.2,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    borderRadius: radius.md,
    ...shadow.sm,
  },
});
