import React from 'react';
import {ActivityIndicator, StatusBar, View} from 'react-native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {AppProvider, useApp} from '@/state/AppState';
import RootNavigator from '@/navigation/RootNavigator';
import LoginScreen from '@/screens/LoginScreen';
import InCallScreen from '@/screens/InCallScreen';
import {colors} from '@/ui/theme';

function Gate() {
  const {ready, signedIn} = useApp();

  if (!ready) {
    return (
      <View style={{flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center'}}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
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
    <GestureHandlerRootView style={{flex: 1}}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" backgroundColor={colors.bg} />
        <AppProvider>
          <Gate />
        </AppProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
