import type { paths } from './api.generated';
import { requestTranslationJSON } from './api';
import type { TextPick } from './reader-phrases';

export interface PhraseTranslation { text: string; sentence: string; translation: string; sentenceTranslation: string; provider: 'mymemory-v1' }

export function translationSentence(pick: TextPick): string | null {
 // Segment on the original paragraph so initials/abbreviations are retained.
 const segments = new Intl.Segmenter('en', { granularity: 'sentence' }).segment(pick.context);
 for (const part of segments) {
  if (part.index <= pick.start && part.index + part.segment.length >= pick.end) {
   const sentence = part.segment.trim().replace(/\s+/g, ' ');
   return sentence.includes(pick.text) && new TextEncoder().encode(sentence).length <= 500 ? sentence : null;
  }
 }
 return null;
}
export async function translatePhrase(pick: TextPick, signal?: AbortSignal): Promise<PhraseTranslation> {
 const sentence = translationSentence(pick);
 if (!sentence) throw new Error('Для перевода выбери фразу в коротком предложении (до 500 байт).');
 const body: paths['/translation']['post']['requestBody']['content']['application/json'] = { text: pick.text, sentence };
 const result = await requestTranslationJSON<unknown>({ method: 'POST', body: JSON.stringify(body), signal });
 if (!isPhraseTranslation(result) || result.text !== pick.text || result.sentence !== sentence) throw new Error('Сервис вернул неподходящий перевод. Попробуй ещё раз.');
 return result;
}
export function isPhraseTranslation(value: unknown): value is PhraseTranslation {
 if (!value || typeof value !== 'object') return false;
 const row = value as Partial<PhraseTranslation>;
 return row.provider === 'mymemory-v1' && [row.text,row.sentence,row.translation,row.sentenceTranslation].every(item => typeof item === 'string' && item.trim().length > 0 && item.length <= 4000);
}
