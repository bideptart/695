import React, {useCallback, useState} from 'react';
import {KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useApp} from '@/state/AppState';
import {Button} from '@/ui/components';
import McmLogo from '@/ui/McmLogo';
import {colors, radius, spacing, type} from '@/ui/theme';

export default function LoginScreen() {
  const {signIn, submitOtp} = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [needsOtp, setNeedsOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const readError = (e: any): string => {
    const api = e?.response?.data?.error?.message ?? e?.response?.data?.message;
    if (api) {
      return String(api);
    }
    if (e?.response?.status === 401) {
      return 'That email address and password did not match. Please try again.';
    }
    if (e?.message?.includes('Network')) {
      return 'No connection. Check your internet and try again.';
    }
    return e?.message ?? 'Something went wrong. Please try again.';
  };

  const onSignIn = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const {requiresOtp} = await signIn(email, password);
      setNeedsOtp(requiresOtp);
    } catch (e) {
      setError(readError(e));
    } finally {
      setBusy(false);
    }
  }, [email, password, signIn]);

  const onVerify = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      await submitOtp(email, otp);
    } catch (e) {
      setError(readError(e));
    } finally {
      setBusy(false);
    }
  }, [email, otp, submitOtp]);

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={{flex: 1}}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {/* The mark alone, centred. Spelling the name out underneath it
              is a website header; an app has the icon and the mark already. */}
          <View style={styles.brand}>
            <McmLogo size={52} />
          </View>
          <Text style={styles.brandSub}>
            Sign in with the same details you use on the console.
          </Text>

          {needsOtp ? (
            <>
              <Text style={styles.label}>Verification code</Text>
              <TextInput
                style={styles.input}
                value={otp}
                onChangeText={setOtp}
                keyboardType="number-pad"
                maxLength={6}
                autoFocus
                placeholder="6-digit code"
                placeholderTextColor={colors.textFaint}
              />
              <Text style={[type.small, {marginBottom: spacing.lg}]}>
                We sent a code to {email}. It expires ten minutes after it was sent.
              </Text>
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <Button label="Verify" onPress={onVerify} busy={busy} disabled={otp.length < 6} />
            </>
          ) : (
            <>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="username"
                placeholder="you@company.com"
                placeholderTextColor={colors.textFaint}
              />
              <Text style={styles.label}>Password</Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                textContentType="password"
                placeholder="Your password"
                placeholderTextColor={colors.textFaint}
              />
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <View style={{height: spacing.md}} />
              <Button
                label="Sign in"
                onPress={onSignIn}
                busy={busy}
                disabled={!email.trim() || password.length < 6}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {flex: 1, backgroundColor: colors.bg},
  content: {padding: spacing.xl, paddingTop: spacing.xxl * 2},
  brand: {alignItems: 'center', marginBottom: spacing.lg},
  brandSub: {
    ...type.small,
    textAlign: 'center',
    marginBottom: spacing.xxl,
  },
  label: {...type.small, marginBottom: spacing.xs, marginTop: spacing.md},
  input: {
    height: 50,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.text,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  error: {color: colors.crit, marginTop: spacing.md, fontSize: 14},
});
