/** The smallest chat a phone can show: the messages, what waits for the person, a field. */
import { useEffect, useReducer, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { AparteChatSession, AparteMessage } from '@aparte/core/logic';
import { openApp } from './turn';

const words = (m: AparteMessage): string => m.content || (m.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('');

export default function App() {
  const [session, setSession] = useState<AparteChatSession | null>(null);
  const [text, setText] = useState('');
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { void openApp(null).then((app) => setSession(app.session)); }, []);
  useEffect(() => {
    if (!session) return undefined;
    const off = [session.subscribe(draw), session.subscribeMessages(draw)];
    return () => { for (const stop of off) stop(); };
  }, [session]);
  if (!session) return null;
  return (
    <View style={{ flex: 1, padding: 24 }}>
      <ScrollView>
        {session.getMessages().map((m) => <Text key={m.id}>{words(m)}</Text>)}
        {session.getSnapshot().waiting.map((w) => (
          <Pressable key={w.id} onPress={() => void session.answer(w.id, { action: 'accept' })}>
            <Text>{w.kind === 'approval' ? `Allow ${w.name}` : w.message}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <TextInput value={text} onChangeText={setText} onSubmitEditing={() => { void session.send(text); setText(''); }} />
    </View>
  );
}
