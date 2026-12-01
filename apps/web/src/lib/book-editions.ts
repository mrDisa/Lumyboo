import type { Book } from './books';

// Discovery is English-only; the full catalog remains available to saved data and readers.
export function englishOriginals(catalog: Book[]): Book[] {
 return catalog.filter(book => book.kind === 'full' && book.language === 'en' && book.originalLanguage === 'en');
}

export function workKey(book: Book): string {
 return book.kind === 'full' ? book.workId ?? book.id : book.id;
}

export function languageName(language: string): string {
 try { return new Intl.DisplayNames(['ru'], { type: 'language' }).of(language) ?? language; }
 catch { return language; }
}

export function editionLabel(book: Book): string {
 if (!book.language) return '';
 const name = languageName(book.language);
 const kind = book.originalLanguage ? (book.language === book.originalLanguage ? 'оригинал' : 'перевод') : '';
 return `${name.charAt(0).toLocaleUpperCase('ru')}${name.slice(1)}${kind ? ` · ${kind}` : ''}`;
}

export function editionsOf(book: Book, catalog: Book[]): Book[] {
 if (book.kind !== 'full') return [book];
 return catalog.filter(candidate => candidate.kind === 'full' && workKey(candidate) === workKey(book));
}

// Filter editions before grouping: an English search must lead to the English text.
export function catalogWorks(catalog: Book[], query = '', genre = 'Все', language = ''): Book[] {
 const needle = query.trim().toLocaleLowerCase('ru');
 const groups = new Map<string, Book[]>();
 for (const book of catalog) {
  if ((genre !== 'Все' && book.genre !== genre) || (language && book.language !== language)) continue;
  const siblings = editionsOf(book, catalog);
  if (needle && !siblings.some(item => `${item.title} ${item.author}`.toLocaleLowerCase('ru').includes(needle))) continue;
  const key = workKey(book);
  groups.set(key, [...(groups.get(key) ?? []), book]);
 }
 return [...groups.values()].map(editions => {
  const direct = needle ? editions.filter(book => `${book.title} ${book.author}`.toLocaleLowerCase('ru').includes(needle)) : [];
  const choices = direct.length ? direct : editions;
  return choices.find(book => book.language === 'ru')
   ?? choices.find(book => book.language && book.language === book.originalLanguage) ?? choices[0];
 });
}
