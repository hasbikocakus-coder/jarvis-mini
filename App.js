import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, Linking, PermissionsAndroid,
  StyleSheet, ActivityIndicator, KeyboardAvoidingView, Platform, SafeAreaView,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system';
import * as Speech from 'expo-speech';
import * as Contacts from 'expo-contacts';
import { initLlama } from 'llama.rn';
import { initWhisper } from 'whisper.rn';

// ---- KOMUT AYRISTIRICI (saf JS) ----
const WORD_NUM = { bir:1, iki:2, uc:3, dort:4, bes:5, alti:6, yedi:7, sekiz:8, dokuz:9, on:10, onbir:11, oniki:12 };
const BIG_NUM = { sifir:0, bir:1, iki:2, uc:3, dort:4, bes:5, alti:6, yedi:7, sekiz:8, dokuz:9, on:10, yirmi:20, otuz:30, kirk:40, elli:50, altmis:60, yetmis:70, seksen:80, doksan:90, yuz:100 };

function norm(s) {
  return s.toLocaleLowerCase('tr-TR')
    .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i')
    .replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u')
    .replace(/[’`´]/g, "'");
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const APPS = {
  youtube: { url: 'vnd.youtube://' },
  whatsapp: { url: 'whatsapp://send' },
  spotify: { url: 'spotify:' },
  instagram: { url: 'instagram://app' },
  telegram: { url: 'tg://' },
  harita: { url: 'geo:0,0?q=' },
  maps: { url: 'geo:0,0?q=' },
  kamera: { intent: 'android.media.action.IMAGE_CAPTURE' },
  ayarlar: { intent: 'android.settings.SETTINGS' },
  alarmlar: { intent: 'android.intent.action.SHOW_ALARMS' },
  takvim: { url: 'content://com.android.calendar/time/' },
  rehber: { url: 'content://contacts/people/' },
  kisiler: { url: 'content://contacts/people/' },
  mesajlar: { url: 'sms:' },
  telefon: { url: 'tel:' },
  gmail: { url: 'mailto:' },
  tarayici: { url: 'https://www.google.com' },
  chrome: { url: 'https://www.google.com' },
  facebook: { url: 'fb://' },
  twitter: { url: 'twitter://' },
  snapchat: { url: 'snapchat://' },
  discord: { url: 'discord://' },
  linkedin: { url: 'linkedin://' },
};
const ALIASES = {
  'fotograf makinesi': 'kamera', muzik: 'spotify', muzig: 'spotify', mail: 'gmail', 'e-posta': 'gmail',
  internet: 'tarayici', mesaj: 'mesajlar', kisi: 'rehber', saat: 'alarmlar', ayar: 'ayarlar',
};

const HELP = 'Yapabildiklerim:\n• 7:30 için alarm kur / beni yedide uyandır\n• yarın 9\'da toplantı hatırlat\n• 10 dakika sayaç kur / yarım saat sonra uyandır\n• not al: süt al / notlarımı oku / 2. notu sil\n• annemi ara / Ali\'ye mesaj at: geliyorum\n• 12*8+5 kaç eder / 200\'ün yüzde 15\'i\n• saat kaç / bugün günlerden ne\n• youtube aç / youtube\'da lofi ara\n• Kadıköy yol tarifi / yakınımdaki eczane\n• google\'da hava durumu ara\n• yazı tura at / zar at / şaka yap\n• Başka her şeyi modelle sohbet olarak konuşurum.';

function reminderText(text) {
  return text
    .replace(/hat[ıi]rlat\w*/gi, '')
    .replace(/\d{1,2}\s*[:.]\s*\d{2}\s*(?:['’]\s*)?(?:de|da|te|ta)?\b/gi, '')
    .replace(/\b\d{1,2}\s*['’]?\s*(?:de|da|te|ta)\b/gi, '')
    .replace(/\b(yar[ıi]n|bug[üu]n|sabah|ak[şs]am|saat)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:\-]+|[\s,:\-]+$/g, '') || 'Hatırlatma';
}

// Kucuk, guvenli hesap makinesi (eval kullanmaz)
function evalMath(expr) {
  const tokens = expr.match(/\d+(?:\.\d+)?|[()+\-*/]/g);
  if (!tokens) return NaN;
  let i = 0;
  function parseExpr() {
    let v = parseTerm();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++]; const r = parseTerm();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  function parseTerm() {
    let v = parseFactor();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++]; const r = parseFactor();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function parseFactor() {
    const tk = tokens[i++];
    if (tk === '-') return -parseFactor();
    if (tk === '+') return parseFactor();
    if (tk === '(') { const v = parseExpr(); i++; return v; }
    return parseFloat(tk);
  }
  const out = parseExpr();
  return i === tokens.length ? out : NaN;
}

function hourFromWords(t) {
  for (const w of t.split(/[^a-z]+/)) {
    if (WORD_NUM[w]) return WORD_NUM[w];
    const base = w.replace(/(de|da|te|ta|ye|ya|e|a)$/, '');
    if (base && WORD_NUM[base]) return WORD_NUM[base];
  }
  return null;
}

const CALL_VERBS = '(?:ara|arar\\s+misin|arasana|arayabilir\\s+misin|arayalim|aramak\\s+istiyorum|telefon\\s+et|telefon\\s+ac|telefon\\s+edelim)';

function parseCommand(original) {
  const text = original.trim();
  const t = norm(text);
  const bare = t.replace(/[!?.,\s]+$/, '');
  let m;

  // YARDIM
  if (/^(yardim|komutlar|neler yapabilirsin|ne yapabilirsin|ne yapabiliyorsun)$/.test(bare)) return { kind: 'say', text: HELP };

  // SOHBET KISAYOLLARI (tam eslesme)
  if (/^(merhaba|merhabalar|selam|selamlar|slm|mrb|hey|heyy)$/.test(bare)) return { kind: 'say', text: pick(['Merhaba! Ne yapayım?', 'Selam! Dinliyorum.', 'Merhaba, buyur.']) };
  if (/^(gunaydin)$/.test(bare)) return { kind: 'say', text: 'Günaydın! Bugün ne yapıyoruz?' };
  if (/^(iyi geceler|iyi aksamlar|iyi gunler)$/.test(bare)) return { kind: 'say', text: 'Sana da! 🙂' };
  if (/^(nasilsin|naber|ne haber|nasil gidiyor|nbr)$/.test(bare)) return { kind: 'say', text: pick(['İyiyim, sağ ol! Sen nasılsın?', 'Gayet iyiyim. Sana nasıl yardımcı olayım?']) };
  if (/^(tesekkurler|tesekkur ederim|sag ol|sagol|eyvallah|saol)$/.test(bare)) return { kind: 'say', text: pick(['Rica ederim!', 'Ne demek, her zaman.']) };
  if (/^(sen kimsin|kimsin|adin ne|ismin ne|adini soyle)$/.test(bare)) return { kind: 'say', text: 'Ben Jarvis Mini. Telefonunda internetsiz çalışan küçük bir asistanım. Komutlar için "yardım" yaz.' };
  if (/yazi\s*tura/.test(t)) return { kind: 'say', text: pick(['Yazı!', 'Tura!']) };
  if (/\bzar\s+(at|sal)|zar\s*at/.test(t)) return { kind: 'say', text: 'Zar: ' + (1 + Math.floor(Math.random() * 6)) };
  if (/(saka|fikra|espri)\s*(yap|anlat|soyle)|(yap|anlat|soyle)\s+.*(saka|fikra|espri)/.test(t)) {
    return { kind: 'say', text: pick([
      'Temel neden kapıyı çalmış? Çünkü zili bozuk, kapıyı da başkası açmış.',
      'Bilgisayar neden soğuk almış? Çünkü penceresi açıkmış.',
      'Telefon neden okula gitmiş? Şarjı bitince ders çalışmak istemiş.',
      'Kitapçıya gitmişim, "Kitaplar bedava mı?" demiş. "Hayır, ama okumak bedava" dedi.',
    ]) };
  }

  // NOTLAR
  m = t.match(/(\d+)\.?\s*(?:numarali\s+)?notu?\s+sil/);
  if (m) return { kind: 'note_delete', index: +m[1] };
  if (/notlari?(mi)?\s+(sil|temizle)/.test(t)) return { kind: 'notes_clear' };
  if (/notlar/.test(t) && !/not\s+(al|et|yaz|ekle)/.test(t)) return { kind: 'notes_list' };
  m = t.match(/^(?:bir\s+)?not\s+(?:al|et|yaz|ekle)\s*[:,\-]?\s*(.*)$/) || t.match(/^not\s*:\s*(.*)$/);
  if (m && m[1]) return { kind: 'note_add', text: text.slice(t.length - m[1].length).trim() };
  m = t.match(/^(?:sunu\s+|bunu\s+)?(.+?)\s+(?:diye\s+)?not\s+(?:al|et|yaz|ekle)$/);
  if (m) return { kind: 'note_add', text: text.slice(t.indexOf(m[1]), t.indexOf(m[1]) + m[1].length).trim() };

  // SAYAC
  const tt = t.replace(/yarim\s+saat/g, '30 dakika')
    .replace(/\b(bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|yirmi|otuz|kirk|elli)\s+(saat|dakika|dk|saniye|sn)/g, (x, w, u) => BIG_NUM[w] + ' ' + u);
  const isTimer = /sayac|zamanlayici|timer|geri\s*sayim/.test(tt) ||
    (/sonra/.test(tt) && /(dakika|dk|saniye|sn|saat)/.test(tt) && /(alarm|hatirlat|uyandir|cal)/.test(tt));
  if (isTimer) {
    let secs = 0;
    for (const x of tt.matchAll(/(\d+)\s*(saat|dakika|dk|saniye|sn)/g)) {
      const n = parseInt(x[1], 10);
      secs += x[2] === 'saat' ? n * 3600 : (x[2] === 'dakika' || x[2] === 'dk') ? n * 60 : n;
    }
    if (secs > 0) return { kind: 'timer', seconds: secs };
  }

  // ALARM / HATIRLATICI / UYANDIR
  const isReminder = /hatirlat/.test(t) && !isTimer;
  const wantsWake = /uyandir/.test(t) && !isTimer;
  if ((/alarm/.test(t) && /(kur|ayarla|calsin|olustur|koy|ekle|caldir)/.test(t)) || isReminder || wantsWake) {
    let h = null, min = 0;
    let a = t.match(/(\d{1,2})\s*[:.]\s*(\d{2})/);
    if (a) { h = +a[1]; min = +a[2]; }
    else {
      a = t.match(/(\d{1,2})(?!\d)/);
      if (a) h = +a[1];
      else h = hourFromWords(t);
      if (/bucuk/.test(t)) min = 30;
    }
    if (h !== null && h <= 23 && min <= 59) {
      if (h < 12 && /(aksam|ogleden sonra|ogleden)/.test(t) && !/sabah/.test(t)) h += 12;
      return { kind: 'alarm', hour: h, minutes: min, message: isReminder ? reminderText(text) : undefined };
    }
    return { kind: 'say', text: 'Saati anlayamadım. Örnek: "yarın 7:30 için alarm kur", "beni yedide uyandır" ya da "yarın 9\'da toplantı hatırlat".' };
  }
  if (/alarm/.test(t) && /(goster|ac|listele)/.test(t)) return { kind: 'open', key: 'alarmlar' };

  // SAAT / TARIH
  if (/saat\s+kac|saat\s+ne\b|saat\s+nedir|saati\s+(kac|soyle)|su\s+an\s+saat/.test(t)) return { kind: 'time' };
  if (/bugun\s+(gunlerden\s+ne|ayin\s+kaci|ne\s+gunu|tarih)|tarih\s+ne|bugunun\s+tarihi|gunlerden\s+ne|ayin\s+kaci|hangi\s+gundeyiz/.test(t)) return { kind: 'date' };

  // YUZDE
  m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:'?\w*)?\s+yuzde\s+(\d+(?:[.,]\d+)?)/);
  if (m) {
    const a = parseFloat(m[1].replace(',', '.')), b = parseFloat(m[2].replace(',', '.'));
    return { kind: 'math', expr: m[1] + ' sayısının %' + m[2] + '\'i', result: Math.round(a * b / 100 * 1e6) / 1e6 };
  }

  // HESAP MAKINESI (rakam ve yazi ile)
  let mathStr = t;
  if (/(carpi|arti|eksi|bolu|kere)/.test(t)) {
    mathStr = mathStr.replace(/\b(sifir|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|yirmi|otuz|kirk|elli|altmis|yetmis|seksen|doksan|yuz)\b/g, (w) => String(BIG_NUM[w]));
  }
  mathStr = mathStr.replace(/hesapla|kac\s+eder|kactir|nedir|kac|=|\?/g, ' ')
    .replace(/\bcarpi\b|\bkere\b|\bx\b/g, '*').replace(/\barti\b/g, '+').replace(/\beksi\b/g, '-').replace(/\bbolu\b/g, '/')
    .replace(/(\d),(\d)/g, '$1.$2').trim();
  if (/^[\d\s.+\-*/()]+$/.test(mathStr) && /\d/.test(mathStr) && /[+\-*/]/.test(mathStr)) {
    const r = evalMath(mathStr);
    if (Number.isFinite(r)) return { kind: 'math', expr: mathStr.replace(/\s+/g, ' '), result: Math.round(r * 1e6) / 1e6 };
  }

  // MESAJ (rehberden isimle)
  m = t.match(/^(.+?)'?(?:ye|ya|e|a)\s+(.+?)\s+diye\s+(?:mesaj|sms)\s+(?:at|gonder|yaz)$/);
  if (m) { const i = t.indexOf(m[2], m[1].length); return { kind: 'sms', name: text.slice(0, m[1].length), body: text.slice(i, i + m[2].length).trim() }; }
  m = t.match(/^(.+?)'?(?:ye|ya|e|a)\s+(?:mesaj|sms)\s+(?:at|gonder|yaz)\s*[:,\-]?\s*(.*)$/);
  if (m) return { kind: 'sms', name: text.slice(0, m[1].length), body: text.slice(t.length - m[2].length).trim() };
  m = t.match(/^(.+?)'?(?:ye|ya|e|a)\s+de\s+ki\s*[:,\-]?\s*(.+)$/);
  if (m) return { kind: 'sms', name: text.slice(0, m[1].length), body: text.slice(t.length - m[2].length).trim() };

  // YOUTUBE ARAMA
  m = t.match(/^youtube(?:'?(?:da|de))?\s+(.+?)(?:\s+(?:ara|izle|cal|dinle|ac))?$/);
  if (m && !['ac', 'baslat', 'calistir'].includes(m[1])) return { kind: 'youtube', q: text.slice(t.indexOf(m[1]), t.indexOf(m[1]) + m[1].length) };

  // TELEFON ARAMA
  if (new RegExp('\\b' + CALL_VERBS + '\\b').test(t) && !/google|internet|web/.test(t)) {
    const digits = t.replace(/[^\d]/g, '');
    if (digits.length >= 7 && digits.length <= 13) return { kind: 'call', number: digits };
    m = t.match(new RegExp('^(.+?)\\s+' + CALL_VERBS + '$'));
    if (m) return { kind: 'call_name', name: text.slice(0, m[1].length) };
  }

  m = t.match(/^(.+?)\s+(?:cal|calsana|dinlet|dinle|izle|izlet)$/);
  if (m) return { kind: 'youtube', q: text.slice(0, m[1].length) };

  // YAKINIMDAKI
  m = t.match(/^(?:bana\s+)?(?:yakinimdaki|en\s+yakin|yakindaki|civardaki)\s+(.+?)(?:\s+(?:goster|bul|ara|nerede))?$/);
  if (m) { const i = t.indexOf(m[1]); return { kind: 'nearby', q: text.slice(i, i + m[1].length) }; }

  // YOL TARIFI
  m = t.match(/^(.+?)\s+(?:icin\s+)?yol\s+tarifi(?:\s+(?:ver|al))?$/);
  if (m) return { kind: 'nav', place: text.slice(0, m[1].length) };
  m = t.match(/^yol\s+tarifi\s+(?:al\s+|ver\s+)?(.+)$/);
  if (m) return { kind: 'nav', place: text.slice(t.length - m[1].length) };
  m = t.match(/^(.+?)'?(?:ye|ya|e|a)\s+(?:nasil\s+gidilir|gitmek\s+istiyorum|gidelim|gitmek\s+icin\s+yol\s+tarifi)/);
  if (m) return { kind: 'nav', place: text.slice(0, m[1].length) };

  // WEB ARAMA
  m = t.match(/^(.+?)\s+(?:icin\s+)?(?:google'?da|internette|internetten)\s+(?:ara|arastir|bak)$/);
  if (m) return { kind: 'search', q: text.slice(0, m[1].length) };
  m = t.match(/(?:google(?:'?da)?|internette|internetten|webde)\s+(.+?)(?:\s+(?:diye\s+)?(?:ara|arastir|aratir|bak))?$/);
  if (m && m[1] && !/^(ara|arastir|aratir|bak)$/.test(m[1])) return { kind: 'search', q: text.slice(t.indexOf(m[1]), t.indexOf(m[1]) + m[1].length) };
  m = t.match(/^(.+?)\s+(?:diye\s+)?(?:google'?la|googla|internetten\s+bak)$/);
  if (m) return { kind: 'search', q: text.slice(0, m[1].length) };
  m = t.match(/^(.+?)\s+(?:hakkinda\s+)?arastir$/);
  if (m) return { kind: 'search', q: text.slice(0, m[1].length) };

  // UYGULAMA AC
  if (/\b(ac|acar\s+misin|acsana|baslat|calistir|gir|girer\s+misin)\b/.test(t)) {
    for (const key of Object.keys(APPS)) { if (t.includes(key)) return { kind: 'open', key }; }
    for (const al of Object.keys(ALIASES)) { if (t.includes(al)) return { kind: 'open', key: ALIASES[al] }; }
    return { kind: 'say', text: 'Bu uygulamayı henüz tanımıyorum. Bildiklerim: ' + Object.keys(APPS).join(', ') + '.' };
  }
  return null;
}

// ---- KOMUT CALISTIRICI ----
const NOTES_FILE = FileSystem.documentDirectory + 'notes.json';
async function readNotes() {
  try {
    const info = await FileSystem.getInfoAsync(NOTES_FILE);
    if (!info.exists) return [];
    return JSON.parse(await FileSystem.readAsStringAsync(NOTES_FILE));
  } catch (e) { return []; }
}
async function writeNotes(list) {
  await FileSystem.writeAsStringAsync(NOTES_FILE, JSON.stringify(list));
}
const two = (n) => String(n).padStart(2, '0');

// Rehberde isim ara: "annemi" -> "annem" -> "anne" diye harf harf kisaltarak dener
async function findContact(rawName) {
  const perm = await Contacts.requestPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Rehber izni verilmedi');
  let name = rawName.split(/['’]/)[0].trim();
  while (name.length >= 3) {
    const res = await Contacts.getContactsAsync({ name, fields: [Contacts.Fields.PhoneNumbers] });
    const hit = res.data.find((c) => c.phoneNumbers && c.phoneNumbers.length);
    if (hit) return { name: hit.name, number: hit.phoneNumbers[0].number.replace(/\s+/g, '') };
    name = name.slice(0, -1);
  }
  return null;
}

async function runCommand(cmd) {
  switch (cmd.kind) {
    case 'say':
      return cmd.text;
    case 'alarm':
      await Linking.sendIntent('android.intent.action.SET_ALARM', [
        { key: 'android.intent.extra.alarm.HOUR', value: cmd.hour },
        { key: 'android.intent.extra.alarm.MINUTES', value: cmd.minutes },
        { key: 'android.intent.extra.alarm.MESSAGE', value: cmd.message || 'Jarvis' },
        { key: 'android.intent.extra.alarm.SKIP_UI', value: true },
      ]);
      return 'Alarm kuruldu: ' + two(cmd.hour) + ':' + two(cmd.minutes) + (cmd.message ? ' (' + cmd.message + ')' : '');
    case 'timer':
      await Linking.sendIntent('android.intent.action.SET_TIMER', [
        { key: 'android.intent.extra.alarm.LENGTH', value: cmd.seconds },
        { key: 'android.intent.extra.alarm.MESSAGE', value: 'Jarvis' },
        { key: 'android.intent.extra.alarm.SKIP_UI', value: true },
      ]);
      return 'Sayaç başladı: ' + Math.round(cmd.seconds / 60 * 10) / 10 + ' dakika.';
    case 'note_add': {
      const list = await readNotes();
      list.push({ t: Date.now(), text: cmd.text });
      await writeNotes(list);
      return 'Not alındı: ' + cmd.text;
    }
    case 'notes_list': {
      const list = await readNotes();
      if (!list.length) return 'Hiç notun yok.';
      return list.map((n, i) => (i + 1) + '. ' + n.text).join('\n');
    }
    case 'note_delete': {
      const list = await readNotes();
      if (cmd.index < 1 || cmd.index > list.length) return 'Böyle bir not yok.';
      const [gone] = list.splice(cmd.index - 1, 1);
      await writeNotes(list);
      return 'Silindi: ' + gone.text;
    }
    case 'notes_clear':
      await writeNotes([]);
      return 'Tüm notlar silindi.';
    case 'time':
      return new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    case 'date':
      return new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    case 'math':
      return cmd.expr + ' = ' + String(cmd.result).replace('.', ',');
    case 'call':
      await Linking.openURL('tel:' + cmd.number);
      return 'Arama ekranı açıldı: ' + cmd.number;
    case 'call_name': {
      const c = await findContact(cmd.name);
      if (!c) return '"' + cmd.name + '" adında bir kişi rehberde bulunamadı.';
      await Linking.openURL('tel:' + c.number);
      return c.name + ' için arama ekranı açıldı.';
    }
    case 'sms': {
      const c = await findContact(cmd.name);
      if (!c) return '"' + cmd.name + '" adında bir kişi rehberde bulunamadı.';
      await Linking.openURL('sms:' + c.number + '?body=' + encodeURIComponent(cmd.body));
      return c.name + ' için mesaj hazırlandı, göndermek sana kaldı.';
    }
    case 'youtube':
      await Linking.openURL('https://www.youtube.com/results?search_query=' + encodeURIComponent(cmd.q));
      return 'YouTube\'da aranıyor: ' + cmd.q;
    case 'nearby':
      await Linking.openURL('geo:0,0?q=' + encodeURIComponent(cmd.q));
      return 'Haritada aranıyor: ' + cmd.q;
    case 'nav':
      await Linking.openURL('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(cmd.place));
      return 'Yol tarifi açılıyor: ' + cmd.place;
    case 'search':
      await Linking.openURL('https://www.google.com/search?q=' + encodeURIComponent(cmd.q));
      return 'Google\'da aranıyor: ' + cmd.q;
    case 'open': {
      const app = APPS[cmd.key];
      if (app.intent) await Linking.sendIntent(app.intent);
      else await Linking.openURL(app.url);
      return cmd.key + ' açılıyor.';
    }
    default:
      return 'Bu komutu anlayamadım.';
  }
}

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

const WHISPER = {
  file: 'ggml-base.bin',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
};

function cleanVoice(raw) {
  let t = (raw || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length < 2) return '';
  if (/altyaz[ıi]|izledi[gğ]iniz i[cç]in|abone ol/i.test(t)) return '';
  return t;
}


const VOICE_WAV = FileSystem.cacheDirectory + 'voice.wav';

// Kayit dosyasi, bitis olayindan biraz sonra yazilabiliyor: hazir olana kadar bekle, sonra cozumle
async function transcribeSaved(ctx) {
  let prev = -1;
  for (let i = 0; i < 20; i++) {
    const info = await FileSystem.getInfoAsync(VOICE_WAV);
    if (info.exists && info.size > 16000 && info.size === prev) break;
    prev = info.exists ? info.size : -1;
    await new Promise((r) => setTimeout(r, 300));
  }
  const info = await FileSystem.getInfoAsync(VOICE_WAV);
  if (!info.exists || info.size < 16000) return '';
  const { promise } = ctx.transcribe(VOICE_WAV, { language: 'tr', maxThreads: 4 });
  const res = await promise;
  return cleanVoice(res && res.result);
}

const MODEL_DIR = FileSystem.documentDirectory + 'models/';
const CHAT_FILE = FileSystem.documentDirectory + 'chat.json';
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
  const loadedRef = useRef(false);
  const whisperRef = useRef(null);
  const stopRef = useRef(null);
  const sendRef = useRef(null);
  const [listening, setListening] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState('');
  const scrollRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        await FileSystem.makeDirectoryAsync(MODEL_DIR, { intermediates: true }).catch(() => {});
        try {
          const ci = await FileSystem.getInfoAsync(CHAT_FILE);
          if (ci.exists) setMessages(JSON.parse(await FileSystem.readAsStringAsync(CHAT_FILE)));
        } catch (e) {}
        loadedRef.current = true;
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

  useEffect(() => {
    if (!loadedRef.current || busy) return;
    FileSystem.writeAsStringAsync(CHAT_FILE, JSON.stringify(messages.slice(-40))).catch(() => {});
  }, [messages, busy]);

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

  async function send(override) {
    const text = (typeof override === 'string' ? override : input).trim();
    if (!text || busy || !ctxRef.current) return;
    const cmd = parseCommand(text);
    if (cmd) {
      setInput('');
      let reply;
      try { reply = await runCommand(cmd); } catch (e) { reply = 'Komut çalışmadı: ' + String(e); }
      setMessages((cur) => [...cur, { role: 'user', content: text }, { role: 'assistant', content: reply }]);
      if (speak) { Speech.stop(); Speech.speak(reply, { language: 'tr-TR' }); }
      return;
    }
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

  sendRef.current = send;

  async function ensureWhisper() {
    if (whisperRef.current) return;
    const path = MODEL_DIR + WHISPER.file;
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) {
      setVoiceMsg('Ses modeli indiriliyor: %0 (bir kez, ~140 MB)');
      const tmp = path + '.part';
      const dl = FileSystem.createDownloadResumable(WHISPER.url, tmp, {}, (p) => {
        if (p.totalBytesExpectedToWrite > 0) {
          setVoiceMsg('Ses modeli indiriliyor: %' + Math.round((p.totalBytesWritten / p.totalBytesExpectedToWrite) * 100));
        }
      });
      await dl.downloadAsync();
      await FileSystem.moveAsync({ from: tmp, to: path });
    }
    setVoiceMsg('Ses modeli yükleniyor...');
    whisperRef.current = await initWhisper({ filePath: path });
    setVoiceMsg('');
  }

  async function toggleMic() {
    if (listening) { if (stopRef.current) stopRef.current(); return; }
    if (busy) return;
    try {
      const perm = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      if (perm !== PermissionsAndroid.RESULTS.GRANTED) { setVoiceMsg('Mikrofon izni verilmedi.'); return; }
      await ensureWhisper();
      Speech.stop();
      await FileSystem.deleteAsync(VOICE_WAV, { idempotent: true });
      const ctx = whisperRef.current;
      const { stop, subscribe } = await ctx.transcribeRealtime({
        language: 'tr',
        realtimeAudioSec: 15,
        realtimeAudioSliceSec: 15,
        realtimeAudioMinSec: 15,
        audioOutputPath: VOICE_WAV.replace('file://', ''),
      });
      stopRef.current = stop;
      setListening(true);
      setVoiceMsg('Dinliyorum... bitirince ⏹ tuşuna bas (en fazla 15 sn).');
      subscribe(async (evt) => {
        if (!evt) return;
        if (evt.error) setVoiceMsg('Hata: ' + evt.error);
        if (evt.isCapturing) return;
        setListening(false); stopRef.current = null;
        try {
          let text = cleanVoice(evt.data && evt.data.result);
          if (!text) {
            setVoiceMsg('Çözümlüyorum...');
            text = await transcribeSaved(ctx);
          }
          if (text) { setVoiceMsg(''); setInput(''); sendRef.current(text); }
          else setVoiceMsg('Ses algılanamadı. Biraz yakın ve net konuşup tekrar dene.');
        } catch (e) {
          setVoiceMsg('Çözümleme hatası: ' + String(e));
        }
      });
    } catch (e) {
      setListening(false); stopRef.current = null;
      setVoiceMsg('Mikrofon hatası: ' + String(e));
    }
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
            Yaz ya da klavyedeki mikrofon tuşuyla konuş.\n\nÖrnekler:\n• 7:30 için alarm kur\n• 10 dakika sayaç kur\n• not al: süt al\n• notlarımı oku\n• youtube aç\n• google'da hava durumu ara\n• annemi ara\n• Ali'ye mesaj at: geliyorum\n• 12*8+5 kaç eder\n• saat kaç\n• Kadıköy yol tarifi\n• youtube'da lofi ara
          </Text>
        )}
        {messages.map((m, i) => (
          <View key={i} style={[styles.bubble, m.role === 'user' ? styles.user : styles.bot]}>
            <Text style={styles.msg}>{m.content || '...'}</Text>
          </View>
        ))}
      </ScrollView>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {!!voiceMsg && <Text style={styles.hint}>{voiceMsg}</Text>}
        <View style={styles.row}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Bir şey söyle..."
            placeholderTextColor="#789"
            onSubmitEditing={send}
          />
          <TouchableOpacity style={[styles.mic, listening && styles.micOn]} onPress={toggleMic}>
            <Text style={styles.btnText}>{listening ? '⏹' : '🎤'}</Text>
          </TouchableOpacity>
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
  mic: { backgroundColor: '#12304a', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, marginRight: 8 },
  micOn: { backgroundColor: '#c62828' },
  send: { backgroundColor: '#1565c0', borderRadius: 10, paddingHorizontal: 16, paddingVertical: 12 },
});
