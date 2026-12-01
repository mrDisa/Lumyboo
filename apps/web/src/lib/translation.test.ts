import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { LocalDatabase } from './db';
import { pickPhrase, savePhrase, savePhraseTranslation } from './reader-phrases';
import { translatePhrase, translationSentence } from './translation';

const pick = pickPhrase('She decided to give up smoking. Next sentence.',15,22,'p')!;
const result = { text: 'give up', sentence: 'She decided to give up smoking.', translation: 'отказаться от', sentenceTranslation: 'Она решила бросить курить.', provider: 'mymemory-v1' as const };
afterEach(() => vi.unstubAllGlobals());
it('sends only the phrase and its containing sentence through the server', async () => {
 const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(result))); vi.stubGlobal('fetch',fetch);
 expect(translationSentence(pick)).toBe(result.sentence);
 expect(await translatePhrase(pick)).toEqual(result);
 expect(fetch).toHaveBeenCalledWith('/api/v1/translation',expect.objectContaining({method:'POST',body:JSON.stringify({text:'give up',sentence:result.sentence})}));
});
it('rejects long or cross-sentence context rather than translating a truncated fragment', () => {
 const long = 'She '+'very '.repeat(110)+'quickly left.';
 expect(translationSentence(pickPhrase(long,0,3,'p')!)).toBeNull();
 const multi = 'One sentence. Another sentence.';
 expect(translationSentence(pickPhrase(multi,4,21,'p')!)).toBeNull();
});
it('rejects stale, malformed and failed responses', async () => {
 vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({...result,text:'bank'}))).mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response(JSON.stringify({error:{message:'Лимит переводов',code:'translation_limit'}}),{status:429})));
 await expect(translatePhrase(pick)).rejects.toThrow('неподходящий');
 await expect(translatePhrase(pick)).rejects.toThrow('неподходящий');
 await expect(translatePhrase(pick)).rejects.toMatchObject({code:'translation_limit'});
});
it('upgrades an original phrase with a durable translation without duplicates or cross-account writes', async () => {
 const guest = new LocalDatabase('translation-guest-test'); const account = new LocalDatabase('translation-account-test','account:a');
 try {
  const value = {...pick,bookId:'book',version:'1',chapter:0};
  const original = await savePhrase(value,guest);
  await savePhraseTranslation(value,result,guest); await savePhraseTranslation(value,result,guest);
  guest.close(); await guest.open();
  expect(await guest.phrases.count()).toBe(1); expect(await account.phrases.count()).toBe(0);
  expect(await guest.phrases.get(original.id)).toMatchObject({createdAt:original.createdAt,translated:result});
  const controller = new AbortController(); controller.abort();
  await expect(savePhraseTranslation({...value,chapter:1},result,guest,controller.signal)).rejects.toThrow();
  expect(await guest.phrases.count()).toBe(1);
  await expect(savePhraseTranslation(value,{...result,text:'bank'},guest)).rejects.toThrow();
  expect(await guest.outbox.count()).toBe(0);
 } finally { await guest.delete(); await account.delete(); }
});
