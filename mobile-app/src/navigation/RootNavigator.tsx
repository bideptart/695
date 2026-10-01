import React from 'react';
import {StyleSheet, Text} from 'react-native';
import {NavigationContainer, DefaultTheme} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import KeypadScreen from '@/screens/KeypadScreen';
import RecentsScreen from '@/screens/RecentsScreen';
import MessagesScreen from '@/screens/MessagesScreen';
import ConversationScreen from '@/screens/ConversationScreen';
import VoicemailScreen from '@/screens/VoicemailScreen';
import ContactsScreen from '@/screens/ContactsScreen';
import MeScreen from '@/screens/MeScreen';
import {colors} from '@/ui/theme';

const Tabs = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

/* Six tabs, matching the scope decision: the phone carries the conversation,
   the website carries the configuration. Administration is deliberately absent
   rather than half-built. */
const TAB_GLYPH: Record<string, string> = {
  Keypad: '⌨',
  Recents: '↻',
  Messages: '✉',
  Voicemail: '⧉',
  Contacts: '☰',
  Me: '☺',
};

function TabBarIcon({name, color}: {name: string; color: string}) {
  return <Text style={{fontSize: 20, color}}>{TAB_GLYPH[name] ?? '•'}</Text>;
}

function MainTabs() {
  return (
    <Tabs.Navigator
      screenOptions={({route}) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textFaint,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
        tabBarIcon: ({color}) => <TabBarIcon name={route.name} color={color} />,
      })}>
      <Tabs.Screen name="Keypad" component={KeypadScreen} />
      <Tabs.Screen name="Recents" component={RecentsScreen} />
      <Tabs.Screen name="Messages" component={MessagesScreen} />
      <Tabs.Screen name="Voicemail" component={VoicemailScreen} />
      <Tabs.Screen name="Contacts" component={ContactsScreen} />
      <Tabs.Screen name="Me" component={MeScreen} />
    </Tabs.Navigator>
  );
}

const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.line,
    primary: colors.accent,
  },
};

export default function RootNavigator() {
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator
        screenOptions={{
          headerStyle: {backgroundColor: colors.surface},
          headerTintColor: colors.text,
        }}>
        <Stack.Screen name="Main" component={MainTabs} options={{headerShown: false}} />
        <Stack.Screen
          name="Conversation"
          component={ConversationScreen}
          options={({route}: any) => ({
            title: route?.params?.thread?.contact_name || route?.params?.thread?.contact_number || 'Message',
          })}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
