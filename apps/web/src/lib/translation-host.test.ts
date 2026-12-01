import { afterEach, expect, it, vi } from 'vitest';
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });
it('enables only translations on Pages and omits all cookies on the external host', async () => {
 vi.resetModules(); vi.stubEnv('VITE_STATIC_HOST','true'); vi.stubEnv('VITE_TRANSLATION_API_ORIGIN','https://translation.example');
 const { requestJSON, requestTranslationJSON, translationAvailable } = await import('./api');
 const fetch = vi.fn().mockResolvedValue(new Response('{}')); vi.stubGlobal('fetch',fetch);
 expect(translationAvailable).toBe(true);
 await requestTranslationJSON({method:'POST',body:'{}'});
 expect(fetch).toHaveBeenCalledWith('https://translation.example/api/v1/translation',expect.objectContaining({credentials:'omit',cache:'no-store'}));
 await expect(requestJSON('/auth/session')).rejects.toMatchObject({code:'preview_only'});
 expect(fetch).toHaveBeenCalledTimes(1);
});
it('keeps translations disabled on Pages until the host is configured', async () => {
 vi.resetModules(); vi.stubEnv('VITE_STATIC_HOST','true'); vi.stubEnv('VITE_TRANSLATION_API_ORIGIN','');
 const { translationAvailable, requestTranslationJSON } = await import('./api');
 expect(translationAvailable).toBe(false);
 await expect(requestTranslationJSON({})).rejects.toMatchObject({code:'translation_disabled'});
});
it('rejects insecure hosts and URL paths before sending anything', async () => {
 for (const origin of ['http://translation.example','https://translation.example/path','https://user:secret@translation.example']) {
  vi.resetModules(); vi.stubEnv('VITE_TRANSLATION_API_ORIGIN',origin);
  const fetch = vi.fn(); vi.stubGlobal('fetch',fetch);
  const { requestTranslationJSON } = await import('./api');
  await expect(requestTranslationJSON({})).rejects.toThrow('Некорректный');
  expect(fetch).not.toHaveBeenCalled();
 }
});
it('cancels a cold start promptly when the card closes', async () => {
 vi.resetModules(); vi.stubEnv('VITE_TRANSLATION_API_ORIGIN','https://translation.example');
 vi.stubGlobal('fetch',vi.fn((_url,init:RequestInit)=>new Promise((_resolve,reject)=>{ init.signal?.addEventListener('abort',()=>reject(init.signal?.reason)); })));
 const { requestTranslationJSON } = await import('./api'); const controller = new AbortController();
 const waiting = expect(requestTranslationJSON({signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
 controller.abort(); await waiting;
});
