import React, {useCallback, useState} from 'react';
import {Alert, Pressable, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useApp} from '@/state/AppState';
import {colors, radius, shadow, spacing, type} from '@/ui/theme';
import {Banner} from '@/ui/components';
import {prettyNumber} from '@/utils/format';

const KEYS: Array<{digit: string; letters?: string}> = [
  {digit: '1'},
  {digit: '2', letters: 'ABC'},
  {digit: '3', letters: 'DEF'},
  {digit: '4', letters: 'GHI'},
  {digit: '5', letters: 'JKL'},
  {digit: '6', letters: 'MNO'},
  {digit: '7', letters: 'PQRS'},
  {digit: '8', letters: 'TUV'},
  {digit: '9', letters: 'WXYZ'},
  {digit: '*'},
  {digit: '0', letters: '+'},
  {digit: '#'},
];

export default function KeypadScreen() {
  const {placeCall, sipStatus, sipDetail} = useApp();
  const [entry, setEntry] = useState('');

  const press = useCallback((digit: string) => {
    setEntry(prev => (prev.length >= 24 ? prev : prev + digit));
  }, []);

  const longZero = useCallback(() => {
    setEntry(prev => (prev.endsWith('0') ? `${prev.slice(0, -1)}+` : `${prev}+`));
  }, []);

  const backspace = useCallback(() => setEntry(prev => prev.slice(0, -1)), []);

  const dial = useCallback(async () => {
    const target = entry.trim();
    if (!target) {
      return;
    }
    try {
      await placeCall(target);
      setEntry('');
    } catch (error: any) {
      Alert.alert('Could not start the call', error?.message ?? 'Please try again in a moment.');
    }
  }, [entry, placeCall]);

  const notReady = sipStatus !== 'registered';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {notReady ? (
        <View style={{paddingTop: spacing.md}}>
          <Banner
            tone={sipStatus === 'failed' ? 'red' : 'amber'}
            text={
              sipStatus === 'failed'
                ? `Not connected to the phone system${sipDetail ? `: ${sipDetail}` : ''}. You cannot make or receive calls yet.`
                : 'Connecting to the phone system…'
            }
          />
        </View>
      ) : null}

      <View style={styles.display}>
        <Text style={styles.entry} numberOfLines={1} adjustsFontSizeToFit>
          {entry ? prettyNumber(entry) : ' '}
        </Text>
      </View>

      <View style={styles.pad}>
        {KEYS.map(key => (
          <Pressable
            key={key.digit}
            accessibilityRole="button"
            accessibilityLabel={`Dial ${key.digit}`}
            onPress={() => press(key.digit)}
            onLongPress={key.digit === '0' ? longZero : undefined}
            style={({pressed}) => [styles.key, pressed ? styles.keyPressed : null]}>
            <Text style={styles.keyDigit}>{key.digit}</Text>
            {key.letters ? <Text style={styles.keyLetters}>{key.letters}</Text> : null}
          </Pressable>
        ))}
      </View>

      <View style={styles.actions}>
        <View style={styles.actionSpacer} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Call"
          disabled={!entry || notReady}
          onPress={dial}
          style={({pressed}) => [
            styles.callButton,
            {opacity: !entry || notReady ? 0.35 : pressed ? 0.8 : 1},
          ]}>
          <Text style={styles.callGlyph}>✆</Text>
        </Pressable>
        <View style={styles.actionSpacer}>
          {entry ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete last digit"
              onPress={backspace}
              onLongPress={() => setEntry('')}
              hitSlop={12}>
              <Text style={styles.backspace}>⌫</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: colors.bg},
  display: {minHeight: 96, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl},
  entry: {...type.h1, fontSize: 34, letterSpacing: 1},
  pad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
  },
  key: {
    width: '30%',
    aspectRatio: 1.35,
    maxHeight: 76,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.sm,
  },
  keyPressed: {backgroundColor: colors.surfaceSunk},
  keyDigit: {fontSize: 28, color: colors.text, fontWeight: '400'},
  keyLetters: {fontSize: 10, color: colors.textFaint, letterSpacing: 2, marginTop: 1},
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  actionSpacer: {width: 64, alignItems: 'center'},
  callButton: {
    width: 68,
    height: 68,
    borderRadius: radius.pill,
    backgroundColor: colors.answer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callGlyph: {fontSize: 30, color: colors.onAccent},
  backspace: {fontSize: 24, color: colors.textDim},
});
