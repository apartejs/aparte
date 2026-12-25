/**
 * The same app with nothing of aparté: every component and module the chat draws with, and what the
 * example adds. What `index.ts` weighs over it is what aparté costs.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { registerRootComponent } from 'expo';
import { StatusBar } from 'expo-status-bar';
import { Suspense, use } from 'react';
import {
  AccessibilityInfo, AppState, FlatList, I18nManager, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text,
  TextInput, View, useColorScheme, useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

const kept = AsyncStorage.getItem('kept');
AppState.addEventListener('change', () => { AccessibilityInfo.announceForAccessibility('changed'); });

function Screen() {
  const { top } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const scheme = useColorScheme();
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      <View style={{ paddingTop: top, direction: I18nManager.isRTL ? 'rtl' : 'ltr' }}><Text>{use(kept) ?? scheme}</Text></View>
      <FlatList data={['a']} renderItem={({ item }) => <Text>{item}</Text>} />
      <ScrollView horizontal><Text>{Platform.OS}{fontScale}</Text></ScrollView>
      <Pressable onPress={() => void Linking.openURL('https://apartejs.dev')}><Text>Open</Text></Pressable>
      <TextInput multiline />
    </KeyboardAvoidingView>
  );
}
const styles = StyleSheet.create({ fill: { flex: 1 } });

registerRootComponent(() => <SafeAreaProvider><StatusBar style="auto" /><Suspense><Screen /></Suspense></SafeAreaProvider>);
