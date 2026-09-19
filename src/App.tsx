import React from 'react';
import {ActivityIndicator, StatusBar, StyleSheet, View} from 'react-native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {AppProvider, useApp} from '@/state/AppState';
import RootNavigator from '@/navigation/RootNavigator';
import LoginScreen from '@/screens/LoginScreen';
import InCallScreen from '@/screens/InCallScreen';
import McmLogo from '@/ui/McmLogo';
import {colors, spacing} from '@/ui/theme';

/* What the person sees while the session is being restored and push tokens are
   collected. It is the mark and nothing else — no name, no tagline, no version
   string. This is the "when it started" moment. */
function Launch() {
  return (
    <View style={styles.launch}>
      <McmLogo size={46} />
      <ActivityIndicator color={colors.accent} style={{marginTop: spacing.xxl}} />
    </View>
  );
}

function Gate() {
  const {ready, signedIn} = useApp();

  if (!ready) {
    return <Launch />;
  }

  return (
    <>
      {signedIn ? <RootNavigator /> : <LoginScreen />}
      {/* Rendered outside the navigator on purpose: a call must be able to
          cover whatever screen the person is on, including the sign-in screen
          during a session that has just expired. */}
      <InCallScreen />
    </>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        {/* The console is a light product. Dark status-bar content is what
            makes the top of the screen legible on it. */}
        <StatusBar barStyle="dark-content" backgroundColor={colors.bg} />
        <AppProvider>
          <Gate />
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  launch: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
