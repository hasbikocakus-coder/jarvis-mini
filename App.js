import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView,
  StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform, SafeAreaView,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system';
import * as Speech from 'expo-speech';
import { initLlama } from 'llama.rn';

const MODELS = [
  {
    id: 'qwen-1.5b',
    label: 'Qwen2.5 1.5B (daha akıllı, ~1.1 GB)',
    file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
  },
  {
    id: 'qwen-0.5b',
    label: 'Qwen2.5 0.5B (daha hızlı, ~0.4 GB)',
    file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
  },
];

const MODEL_DIR = FileSystem.documentDirectory + 'models/';
const SYSTEM_PROMPT =
  'Sen Jarvis adında, telefonda çalışan kişisel bir asistansın. Her zaman Türkçe, kısa ve net cevap ver.';

export default function App() {
  const [stage, setStage] = useState('checking'); // checking | pick | downloading | loading | chat
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [speak, setSpeak] = useState(true);
  const ctxRef = useRef(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        await FileSystem.makeDirectoryAsync(MODEL_DIR, { intermediates: true }).catch(() => {});
        for (const m of MODELS) {
          const info = await FileSystem.getInfoAsync(MODEL_DIR + m.file);
          if (info.exists) { await loadModel(m); return; }
        }
        setStage('pick');
      } catch (e) {
        setError(String(e)); setStage('pick');
      }
    })();
  }, []);

  async function download(m) {
    setError(''); setProgress(0); setStage('downloading');
    try {
      const tmp = MODEL_DIR + m.file + '.part';
      const dl = FileSystem.createDownloadResumable(m.url, tmp, {}, (p) => {
        if (p.totalBytesExpectedToWrite > 0) {
          setProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
        }
      });
      await dl.downloadAsync();
      await FileSystem.moveAsync({ from: tmp, to: MODEL_DIR + m.file });
      await loadModel(m);
    } catch (e) {
      setError('İndirme hatası: ' + String(e)); setStage('pick');
    }
  }

  async function loadModel(m) {
    setStage('loading');
    try {
      if (ctxRef.current) { await ctxRef.current.release().catch(() => {}); ctxRef.current = null; }
      const path = (MODEL_DIR + m.file).replace('file://', '');
      ctxRef.current = await initLlama({
        model: path,
        n_ctx: 1024,
        n_gpu_layers: 0,
        use_mlock: false,
      });
      setStage('chat');
    } catch (e) {
      setError('Model yüklenemedi: ' + String(e)); setStage('pick');
    }
  }

  async function send() {
    const text = input.trim();
    if (!text || busy || !ctxRef.current) return;
    setInput(''); setBusy(true);
    const history = [...messages, { role: 'user', content: text }];
    setMessages([...history, { role: 'assistant', content: '' }]);
    try {
      const result = await ctxRef.current.completion(
        {
          messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...history.slice(-4)],
          n_predict: 200,
          temperature: 0.7,
          top_p: 0.9,
          penalty_repeat: 1.2,
          stop: ['<|im_end|>'],
        },
        (data) => {
          setMessages((cur) => {
            const copy = [...cur];
            copy[copy.length - 1] = {
              role: 'assistant',
              content: (copy[copy.length - 1].content || '') + data.token,
            };
            return copy;
          });
        }
      );
      const finalText = (result.text || '').trim();
      setMessages([...history, { role: 'assistant', content: finalText }]);
      if (speak && finalText) Speech.speak(finalText, { language: 'tr-TR' });
    } catch (e) {
      setMessages([...history, { role: 'assistant', content: 'Hata: ' + String(e) }]);
    }
    setBusy(false);
  }

  if (stage !== 'chat') {
    return (
      <SafeAreaView style={styles.center}>
        <StatusBar style="light" />
        <Text style={styles.title}>JARVIS MINI</Text>
        {(stage === 'checking' || stage === 'loading') && (
          <>
            <ActivityIndicator size="large" color="#4fc3f7" />
            <Text style={styles.sub}>{stage === 'loading' ? 'Model yükleniyor...' : 'Kontrol ediliyor...'}</Text>
          </>
        )}
        {stage === 'downloading' && (
          <>
            <ActivityIndicator size="large" color="#4fc3f7" />
            <Text style={styles.sub}>İndiriliyor: %{Math.round(progress * 100)}</Text>
            <Text style={styles.hint}>Uygulamayı kapatma, Wi-Fi'de kal.</Text>
          </>
        )}
        {stage === 'pick' && (
          <>
            <Text style={styles.sub}>Bir model seç (sadece ilk seferde internet gerekir):</Text>
            {MODELS.map((m) => (
              <TouchableOpacity key={m.id} style={styles.btn} onPress={() => download(m)}>
                <Text style={styles.btnText}>{m.label}</Text>
              </TouchableOpacity>
            ))}
          </>
        )}
        {!!error && <Text style={styles.err}>{error}</Text>}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Text style={styles.title}>JARVIS MINI</Text>
        <View style={{ alignItems: 'flex-end' }}>
          <TouchableOpacity onPress={() => { setSpeak(!speak); Speech.stop(); }}>
            <Text style={styles.sub}>{speak ? '🔊 Ses açık' : '🔇 Ses kapalı'}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.tools}>
        <TouchableOpacity onPress={() => { Speech.stop(); setMessages([]); }}>
          <Text style={styles.toolText}>🗑 Sohbeti temizle</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setStage('pick')}>
          <Text style={styles.toolText}>🔁 Model değiştir</Text>
        </TouchableOpacity>
      </View>
      <ScrollView
        ref={scrollRef}
        style={styles.list}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
      >
        {messages.length === 0 && (
          <Text style={styles.hint}>
            Yaz ya da klavyedeki mikrofon tuşuyla konuş. Uçak modunda da çalışır.
          </Text>
        )}
        {messages.map((m, i) => (
          <View key={i} style={[styles.bubble, m.role === 'user' ? styles.user : styles.bot]}>
            <Text style={styles.msg}>{m.content || '...'}</Text>
          </View>
        ))}
      </ScrollView>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.row}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Bir şey söyle..."
            placeholderTextColor="#789"
            onSubmitEditing={send}
          />
          <TouchableOpacity style={styles.send} onPress={send} disabled={busy}>
            <Text style={styles.btnText}>{busy ? '…' : 'Gönder'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0a1420' },
  center: { flex: 1, backgroundColor: '#0a1420', alignItems: 'center', justifyContent: 'center', padding: 24 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  title: { color: '#4fc3f7', fontSize: 20, fontWeight: 'bold', letterSpacing: 3 },
  sub: { color: '#cfe8f5', fontSize: 15, marginTop: 12, textAlign: 'center' },
  hint: { color: '#789', fontSize: 13, margin: 12, textAlign: 'center' },
  err: { color: '#ff8a80', marginTop: 16, textAlign: 'center' },
  btn: { backgroundColor: '#12304a', borderColor: '#4fc3f7', borderWidth: 1, borderRadius: 10, padding: 14, marginTop: 14 },
  btnText: { color: '#fff', fontSize: 15, textAlign: 'center' },
  tools: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 6 },
  toolText: { color: '#8fb8d0', fontSize: 13 },
  list: { flex: 1, paddingHorizontal: 12 },
  bubble: { padding: 12, borderRadius: 12, marginVertical: 5, maxWidth: '85%' },
  user: { alignSelf: 'flex-end', backgroundColor: '#1565c0' },
  bot: { alignSelf: 'flex-start', backgroundColor: '#16283a' },
  msg: { color: '#fff', fontSize: 15 },
  row: { flexDirection: 'row', padding: 10, alignItems: 'center' },
  input: { flex: 1, backgroundColor: '#12202e', color: '#fff', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginRight: 8 },
  send: { backgroundColor: '#1565c0', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12 },
});
