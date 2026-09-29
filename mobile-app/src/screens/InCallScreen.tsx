import React, {useEffect, useMemo, useState} from 'react';
import {Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useApp} from '@/state/AppState';
import {useLiveTranscript} from '@/state/useLiveTranscript';
import {colors, radius, shadow, spacing, type} from '@/ui/theme';
import {Avatar} from '@/ui/components';
import McmLogo from '@/ui/McmLogo';
import {duration, initialsOf, prettyNumber} from '@/utils/format';

/* Shown over everything whenever a call exists. The phone's own call screen
   handles the lock screen and the answer/decline moment; this is what the
   person sees once they are in the app and talking — including the live
   transcript, which is the one piece of AI that genuinely belongs on a
   handset. */
export default function InCallScreen() {
  const {call, endCall, toggleMute, toggleHold, setSpeaker, sendDtmf, transferCall, answerCall} =
    useApp();
  const [speakerOn, setSpeakerOn] = useState(false);
  const [held, setHeld] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [transferTo, setTransferTo] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const transcript = useLiveTranscript(call?.id ?? null);

  useEffect(() => {
    if (!call?.startedAt) {
      setElapsed(0);
      return;
    }
    const started = call.startedAt;
    const tick = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(tick);
  }, [call?.startedAt]);

  /* Reset the per-call controls when a new call begins, or the second call
     inherits the first one's mute state and the person is inaudible without
     knowing why. */
  useEffect(() => {
    setSpeakerOn(false);
    setHeld(false);
    setShowKeypad(false);
    setShowTransfer(false);
    setTransferTo('');
  }, [call?.id]);

  const statusLine = useMemo(() => {
    if (!call) {
      return '';
    }
    switch (call.state) {
      case 'ringing':
        return call.direction === 'in' ? 'Incoming call' : 'Ringing…';
      case 'connecting':
        return 'Connecting…';
      case 'held':
        return 'On hold';
      case 'active':
        return duration(elapsed);
      default:
        return '';
    }
  }, [call, elapsed]);

  if (!call || call.state === 'ended') {
    return null;
  }

  const answering = call.direction === 'in' && call.state === 'ringing';

  return (
    <Modal visible animationType="slide" statusBarTranslucent>
      <SafeAreaView style={styles.safe}>
        <View style={styles.identity}>
          {answering ? (
            <>
              <McmLogo size={22} />
              <View style={styles.ringingPill}>
                <Text style={styles.ringingText}>INCOMING CALL</Text>
              </View>
            </>
          ) : null}
          <View style={answering ? styles.bigAvatar : undefined}>
            <Avatar
              label={initialsOf(call.remoteName, call.remoteNumber)}
              tint={colors.accentWash}
            />
          </View>
          <Text style={[styles.name, answering ? styles.nameBig : null]} numberOfLines={1}>
            {call.remoteName || prettyNumber(call.remoteNumber)}
          </Text>
          {call.remoteName && call.remoteName !== call.remoteNumber ? (
            <Text style={styles.number}>{prettyNumber(call.remoteNumber)}</Text>
          ) : null}
          {answering ? null : <Text style={styles.status}>{statusLine}</Text>}
        </View>

        {call.state === 'active' ? (
          <View style={styles.transcriptBox}>
            <Text style={styles.transcriptLabel}>LIVE TRANSCRIPT</Text>
            <ScrollView style={styles.transcriptScroll} contentContainerStyle={{paddingBottom: spacing.sm}}>
              {transcript.length === 0 ? (
                <Text style={styles.transcriptWaiting}>
                  Listening. Words appear here as they are spoken.
                </Text>
              ) : (
                transcript.map((line, index) => (
                  <Text key={`${line.at}-${index}`} style={styles.transcriptLine}>
                    <Text style={styles.transcriptWho}>{line.speaker}: </Text>
                    {line.text}
                  </Text>
                ))
              )}
            </ScrollView>
          </View>
        ) : (
          <View style={{flex: 1}} />
        )}

        {!answering ? (
          <View style={styles.controls}>
            <Control
              label="Mute"
              glyph="🔇"
              active={call.muted}
              onPress={toggleMute}
            />
            <Control
              label="Keypad"
              glyph="⌨"
              active={showKeypad}
              onPress={() => setShowKeypad(v => !v)}
            />
            <Control
              label="Speaker"
              glyph="🔊"
              active={speakerOn}
              onPress={() => {
                const next = !speakerOn;
                setSpeakerOn(next);
                setSpeaker(next);
              }}
            />
            <Control
              label="Hold"
              glyph="⏸"
              active={held}
              onPress={() => {
                setHeld(v => !v);
                toggleHold();
              }}
            />
            <Control
              label="Transfer"
              glyph="↗"
              active={showTransfer}
              onPress={() => setShowTransfer(v => !v)}
            />
            <Control label="Add" glyph="＋" disabled onPress={() => {}} />
          </View>
        ) : null}

        {showKeypad ? (
          <View style={styles.dtmfRow}>
            {'123456789*0#'.split('').map(d => (
              <Pressable key={d} style={styles.dtmfKey} onPress={() => sendDtmf(d)}>
                <Text style={styles.dtmfText}>{d}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {showTransfer ? (
          <View style={styles.transferRow}>
            <TextInput
              style={styles.transferInput}
              placeholder="Extension or number"
              placeholderTextColor={colors.textFaint}
              keyboardType="phone-pad"
              value={transferTo}
              onChangeText={setTransferTo}
            />
            <Pressable
              style={styles.transferGo}
              disabled={!transferTo.trim()}
              onPress={() => {
                transferCall(transferTo.trim());
                setShowTransfer(false);
                setTransferTo('');
              }}>
              <Text style={styles.transferGoText}>Transfer</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.endRow}>
          <View style={styles.endItem}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={answering ? 'Decline' : 'End call'}
              style={[styles.bigButton, {backgroundColor: colors.crit}]}
              onPress={endCall}>
              <Text style={styles.bigGlyph}>✕</Text>
            </Pressable>
            {answering ? <Text style={styles.endLabel}>Decline</Text> : null}
          </View>
          {answering ? (
            <View style={styles.endItem}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Answer"
                style={[styles.bigButton, {backgroundColor: colors.answer}]}
                onPress={answerCall}>
                <Text style={styles.bigGlyph}>✆</Text>
              </Pressable>
              <Text style={styles.endLabel}>Answer</Text>
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function Control({
  label,
  glyph,
  active,
  disabled,
  onPress,
}: {
  label: string;
  glyph: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{selected: Boolean(active), disabled: Boolean(disabled)}}
      disabled={disabled}
      onPress={onPress}
      style={styles.control}>
      <View style={[styles.controlCircle, active ? styles.controlActive : null, disabled ? {opacity: 0.3} : null]}>
        <Text style={styles.controlGlyph}>{glyph}</Text>
      </View>
      <Text style={[styles.controlLabel, disabled ? {opacity: 0.3} : null]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg},
  identity: {alignItems: 'center', paddingTop: spacing.xxl, gap: spacing.sm},
  ringingPill: {
    backgroundColor: colors.accentWash,
    borderWidth: 1,
    borderColor: colors.accentEdge,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    marginTop: spacing.lg,
  },
  ringingText: {
    fontSize: 10.5,
    letterSpacing: 1.4,
    fontWeight: '800',
    color: colors.accentInk,
  },
  /* An incoming caller gets the room the moment deserves. */
  bigAvatar: {transform: [{scale: 1.9}], marginVertical: spacing.xl},
  nameBig: {fontSize: 26},
  endItem: {alignItems: 'center', gap: spacing.sm},
  endLabel: {...type.small, fontWeight: '600'},
  name: {...type.h1, marginTop: spacing.md, textAlign: 'center'},
  number: {...type.small},
  status: {...type.small, color: colors.accent, marginTop: spacing.xs, fontVariant: ['tabular-nums']},
  transcriptBox: {
    flex: 1,
    marginTop: spacing.xl,
    /* The console paints anything the AI produced in its own violet wash, so a
       transcript is never mistaken for something you can press. */
    backgroundColor: colors.aiWash,
    borderWidth: 1,
    borderColor: colors.aiEdge,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  transcriptLabel: {fontSize: 10, letterSpacing: 1.5, color: colors.aiInk, marginBottom: spacing.sm, fontWeight: '700'},
  transcriptScroll: {flex: 1},
  transcriptWaiting: {...type.small, fontStyle: 'italic'},
  transcriptLine: {...type.body, fontSize: 14, marginBottom: spacing.sm, lineHeight: 20, color: colors.text},
  transcriptWho: {color: colors.aiInk, fontWeight: '700'},
  controls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    paddingVertical: spacing.lg,
    rowGap: spacing.lg,
  },
  control: {width: '30%', alignItems: 'center', gap: spacing.xs},
  controlCircle: {
    width: 58,
    height: 58,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.sm,
  },
  controlActive: {backgroundColor: colors.accentWash, borderWidth: 1, borderColor: colors.accentEdge},
  controlGlyph: {fontSize: 22},
  controlLabel: {...type.tiny, fontSize: 12},
  dtmfRow: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm},
  dtmfKey: {
    width: 54,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dtmfText: {color: colors.text, fontSize: 18},
  transferRow: {flexDirection: 'row', gap: spacing.sm, alignItems: 'center'},
  transferInput: {
    flex: 1,
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.text,
    paddingHorizontal: spacing.md,
  },
  transferGo: {
    height: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.sm,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transferGoText: {color: colors.onAccent, fontWeight: '600'},
  endRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xxl,
    paddingVertical: spacing.xl,
    alignItems: 'flex-start',
  },
  bigButton: {
    width: 70,
    height: 70,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigGlyph: {fontSize: 28, color: colors.onAccent},
});
