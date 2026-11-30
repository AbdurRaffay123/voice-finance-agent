import { LIMITS } from '@/lib/limits';

const SOUND = 'blank[_ ]?audio|silence|music(?: playing)?|noise|background noise|inaudible|applause|laugh(?:s|ter|ing)?|sighs?|cough(?:s|ing)?|typing|wind(?: blowing)?|beep(?:s|ing)?|static|no audio|clicks?|clicking|breathing|footsteps|engine|crying|sniffs?|door (?:opens|closes)|phone (?:rings|ringing)|speaking (?:in )?foreign language';
/** Whisper writes sounds as [MUSIC] or (coughs). Only known sound words are removed: "(500 rupees)" stays. */
const TAG = new RegExp(`[\\[(*]\\s*(?:${SOUND})\\s*[\\])*]`, 'gi');

/** One clean line of text. `cut` = over the length limit, the rest is not there and the user must be told. */
export function cleanTranscript(parts: readonly string[]): { text: string; cut: boolean } {
  const text = parts.join(' ').replace(TAG, ' ').replace(/[♪♫]/g, ' ').replace(/\s+/g, ' ').trim();
  const heard = /[\p{L}\p{N}]/u.test(text) ? text : '';
  if (heard.length <= LIMITS.transcript) return { text: heard, cut: false };
  const head = heard.slice(0, LIMITS.transcript), space = head.lastIndexOf(' ');
  return { text: (space > LIMITS.transcript - 200 ? head.slice(0, space) : head).trimEnd(), cut: true };
}
