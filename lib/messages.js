// Messages between TFA and the client, kept on the brief so the whole
// conversation stays in SpotFlow. A message is
//   { id, at, from: 'tfa' | 'klant', who, text, topic, via }
// `who` is a display name ("TFA" or the staff member), `topic` is one of TOPICS,
// and `via` is empty for messages written in SpotFlow or names the channel
// ('e-mail', 'Frame.io', 'telefoon', 'anders') when staff log feedback the
// client gave outside SpotFlow ("namens klant", from 'klant').
//
// Unread state is two brief-level timestamps: when the client last opened the
// thread (messagesClientSeenAt) and when staff last did (messagesStaffReadAt).
// Pure functions, no database access.
import { parseJsonArray } from './jsonArray.js';

export const MESSAGE_TOPICS = { algemeen: 'Algemeen', script: 'Script', productie: 'Productie', levering: 'Levering' };
export const MAX_MESSAGES = 300;
export const MAX_MESSAGE_LENGTH = 4000;
export const VIA_CHANNELS = ['e-mail', 'Frame.io', 'telefoon', 'anders'];

export function messagesOf(brief) {
  return parseJsonArray(brief && brief.messages).filter((m) => m && typeof m.text === 'string' && (m.from === 'tfa' || m.from === 'klant'));
}

export function cleanMessageText(raw) {
  return String(raw == null ? '' : raw).replace(/\r\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim().slice(0, MAX_MESSAGE_LENGTH);
}

// Builds a stored message; returns null when there is nothing to send.
export function buildMessage({ from, who, text, topic, via, at, id }) {
  const clean = cleanMessageText(text);
  if (!clean) return null;
  const f = from === 'klant' ? 'klant' : 'tfa';
  const channel = f === 'klant' && VIA_CHANNELS.includes(via) ? via : '';
  return {
    id: id || Math.random().toString(36).slice(2, 10),
    at: at || new Date().toISOString(),
    from: f,
    who: String(who || (f === 'tfa' ? 'TFA' : 'Klant')).slice(0, 60),
    text: clean,
    topic: MESSAGE_TOPICS[topic] ? topic : 'algemeen',
    via: channel,
  };
}

// New list with the message appended (oldest first), capped.
export function appendMessage(brief, message) {
  const list = messagesOf(brief).concat(message ? [message] : []);
  return list.slice(-MAX_MESSAGES);
}

const t = (iso) => (iso ? new Date(iso).getTime() || 0 : 0);

// Messages the client wrote themselves in SpotFlow that staff has not opened yet.
// Feedback that staff logged on the client's behalf (via set) never counts as unread.
export function staffUnreadMessages(brief) {
  const seen = t(brief && brief.messagesStaffReadAt);
  return messagesOf(brief).filter((m) => m.from === 'klant' && !m.via && t(m.at) > seen);
}

// Messages from TFA the client has not opened yet.
export function clientUnreadMessages(brief) {
  const seen = t(brief && brief.messagesClientSeenAt);
  return messagesOf(brief).filter((m) => m.from === 'tfa' && t(m.at) > seen);
}

// The text the AI may use as "what the client said": the client's own messages
// and feedback logged on their behalf, newest last. Optionally only one topic.
export function clientFeedbackTexts(brief, { topic = '', limit = 5 } = {}) {
  return messagesOf(brief).filter((m) => m.from === 'klant' && (!topic || m.topic === topic)).slice(-limit).map((m) => m.text);
}
