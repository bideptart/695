import React from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View, ViewStyle} from 'react-native';
import {colors, radius, spacing, type} from './theme';

export const Screen = ({children, style}: {children: React.ReactNode; style?: ViewStyle}) => (
  <View style={[styles.screen, style]}>{children}</View>
);

export const ScreenTitle = ({title, subtitle}: {title: string; subtitle?: string}) => (
  <View style={styles.header}>
    <Text style={type.h1}>{title}</Text>
    {subtitle ? <Text style={[type.small, {marginTop: 2}]}>{subtitle}</Text> : null}
  </View>
);

export const Avatar = ({label, tint}: {label: string; tint?: string}) => (
  <View style={[styles.avatar, tint ? {backgroundColor: tint} : null]}>
    <Text style={styles.avatarText}>{label}</Text>
  </View>
);

export const Row = ({
  title,
  subtitle,
  meta,
  left,
  right,
  onPress,
}: {
  title: string;
  subtitle?: string;
  meta?: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  onPress?: () => void;
}) => (
  <Pressable
    onPress={onPress}
    android_ripple={{color: colors.surfaceAlt}}
    style={({pressed}) => [styles.row, pressed && onPress ? {opacity: 0.6} : null]}>
    {left}
    <View style={styles.rowBody}>
      <Text style={styles.rowTitle} numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.rowSub} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </View>
    {meta ? <Text style={styles.rowMeta}>{meta}</Text> : null}
    {right}
  </Pressable>
);

export const Button = ({
  label,
  onPress,
  tone = 'accent',
  disabled,
  busy,
}: {
  label: string;
  onPress: () => void;
  tone?: 'accent' | 'danger' | 'quiet';
  disabled?: boolean;
  busy?: boolean;
}) => {
  const bg =
    tone === 'danger' ? colors.red : tone === 'quiet' ? colors.surfaceAlt : colors.accent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({pressed}) => [
        styles.button,
        {backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1},
      ]}>
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{label}</Text>}
    </Pressable>
  );
};

/* Used wherever a list is empty. An empty screen with no words on it reads as
   broken; saying which case it is prevents a support call. */
export const Empty = ({title, hint}: {title: string; hint?: string}) => (
  <View style={styles.empty}>
    <Text style={[type.h2, {textAlign: 'center'}]}>{title}</Text>
    {hint ? (
      <Text style={[type.small, {textAlign: 'center', marginTop: spacing.sm}]}>{hint}</Text>
    ) : null}
  </View>
);

export const Loading = () => (
  <View style={styles.empty}>
    <ActivityIndicator color={colors.accent} />
  </View>
);

/* A failure has to say what failed and what to do, never just "Error". */
export const Failed = ({message, onRetry}: {message: string; onRetry: () => void}) => (
  <View style={styles.empty}>
    <Text style={[type.body, {textAlign: 'center'}]}>{message}</Text>
    <View style={{height: spacing.lg}} />
    <Button label="Try again" tone="quiet" onPress={onRetry} />
  </View>
);

export const Banner = ({text, tone = 'amber'}: {text: string; tone?: 'amber' | 'red'}) => (
  <View style={[styles.banner, {borderLeftColor: tone === 'red' ? colors.red : colors.amber}]}>
    <Text style={type.small}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
  screen: {flex: 1, backgroundColor: colors.bg},
  header: {paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowBody: {flex: 1},
  rowTitle: {fontSize: 16, color: colors.text, fontWeight: '500'},
  rowSub: {fontSize: 13, color: colors.textDim, marginTop: 2},
  rowMeta: {fontSize: 12, color: colors.textFaint},
  avatar: {
    width: 42,
    height: 42,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {color: colors.text, fontWeight: '600', fontSize: 14},
  button: {
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  buttonText: {color: '#fff', fontSize: 16, fontWeight: '600'},
  empty: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl},
  banner: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderLeftWidth: 3,
    borderRadius: radius.sm,
  },
});
