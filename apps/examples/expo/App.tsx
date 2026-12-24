import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { Suspense, use } from 'react';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AparteConversationManager } from '@aparte/core/logic';
import { AparteChat, keyValueStorage, useChatSession } from '@aparte/react-native';
import { makeConfig } from './config';

const config = makeConfig();
const manager = new AparteConversationManager(keyValueStorage(AsyncStorage));
/** The conversation the app was left on, or none. */
const last = manager.init().then(() => manager.conversations[0]?.id ?? null, () => null);

function Chat() {
    const session = useChatSession({ config, conversation: { manager, id: use(last) } });
    return <AparteChat session={session} insets={useSafeAreaInsets()} placeholder="Ask anything" />;
}

export default function App() {
    return <SafeAreaProvider><StatusBar style="auto" /><Suspense><Chat /></Suspense></SafeAreaProvider>;
}
