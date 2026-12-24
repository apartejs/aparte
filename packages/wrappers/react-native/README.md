# @aparte/react-native

An AI chat screen for Expo apps, drawn with native components: replies written word by word, tools
that wait for a yes, a conversation kept on the phone, your own components where you want them.

**Experimental.** It needs Expo 58.1 or later, and a name may change in a 0.x.

```tsx
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Suspense, use } from 'react';
import { AparteConversationManager, AparteLogicConfig } from '@aparte/core/logic';
import { AparteChat, keyValueStorage, useChatSession } from '@aparte/react-native';

// Your model and your tools, as on the web.
const config = new AparteLogicConfig();
const manager = new AparteConversationManager(keyValueStorage(AsyncStorage));
/** The conversation the app was left on, or none. */
const last = manager.init().then(() => manager.conversations[0]?.id ?? null, () => null);

function Chat() {
    const session = useChatSession({ config, conversation: { manager, id: use(last) } });
    return <AparteChat session={session} />;
}

export default function App() {
    return <Suspense><Chat /></Suspense>;
}
```

An approval asked before the app was killed is asked again when it opens, and the tool runs once.

Documentation: [apartejs.dev/frameworks/react-native](https://apartejs.dev/frameworks/react-native/).
MIT.
