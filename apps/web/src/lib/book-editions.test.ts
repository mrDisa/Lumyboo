import { expect, it } from 'vitest';
import type { Book } from './books';
import { catalogWorks, englishOriginals, editionsOf, editionLabel } from './book-editions';

const ru = { id: 'work-ru', workId: 'work', title: 'Приключения', author: 'Автор', genre: 'Классика', kind: 'full', language: 'ru', originalLanguage: 'en' } as Book;
const en = { ...ru, id: 'work-en', title: 'Adventures', language: 'en' };
const other = { ...ru, id: 'another-work', workId: 'another-work', title: 'Другая книга' };

it('limits discovery to full English originals without removing saved editions', () => {
 const catalog = [ru, en, other, { ...en, id: 'excerpt', kind: 'excerpt' as const },
  { ...en, id: 'translation', originalLanguage: 'ru' }, { ...en, id: 'unknown', originalLanguage: undefined }];
 const before = structuredClone(catalog);
 expect(catalogWorks(englishOriginals(catalog))).toEqual([en]);
 expect(catalog).toEqual(before);
 expect(editionsOf(ru, catalog)).toContain(ru);
});

it('counts a translation and an original as one work, preserving unrelated editions', () => {
 expect(catalogWorks([en, ru, other]).map(book => book.id)).toEqual(['work-ru', 'another-work']);
 expect(editionsOf(en, [ru, en, other])).toEqual([ru, en]);
});
it('opens the matched language and can search a translated title while filtering originals', () => {
 expect(catalogWorks([ru, en], 'Adventures')[0].id).toBe(en.id);
 expect(catalogWorks([ru, en], 'Приключения', 'Все', 'en')[0].id).toBe(en.id);
 expect(catalogWorks([ru, en], '', 'Все', 'fr')).toEqual([]);
});
it('keeps excerpts separate and never infers an original from a missing language decision', () => {
 const excerpt = { ...ru, id: 'excerpt', kind: 'excerpt' as const };
 expect(catalogWorks([ru, en, excerpt])).toHaveLength(2);
 expect(editionsOf(excerpt, [ru, en, excerpt])).toEqual([excerpt]);
 expect(editionLabel({ ...en, originalLanguage: undefined })).not.toContain('оригинал');
 expect(editionLabel(en)).toBe('Английский · оригинал');
 expect(editionLabel(ru)).toBe('Русский · перевод');
});
it('keeps older manifests and saved edition identities intact', () => {
 const legacy = { ...ru, id: 'legacy', workId: undefined, language: undefined, originalLanguage: undefined };
 expect(catalogWorks([legacy, ru, en]).map(book => book.id)).toEqual(['legacy', 'work-ru']);
 expect(ru.id).not.toBe(en.id);
 expect(catalogWorks([en])[0].id).toBe(en.id);
});
