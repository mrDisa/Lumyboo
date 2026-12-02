import type { Book } from './books';
import type { LocalDatabase } from './db';
import guides from '../data/reading-guides.json';
export const placementVersion = 'reading-v1' as const;
export const bands = { start: 'Первые шаги в чтении', supported: 'Чтение с опорой', independent: 'Готовность к более сложному тексту' };
export type ReadingBand = keyof typeof bands;
export interface ReadingProfile {
 id: 'reading'; version: typeof placementVersion; completedAt: string;
 answers: number[]; score: number; band: ReadingBand; genre: string; format: 'any' | 'stories' | 'continuous'; length?: 'any' | 'shorter' | 'longer';
}
// Original assessment material. This short screen is a reading orientation,
// not a standardized CEFR test or an estimate of speaking/listening skills.
export const questions = [
 { skill: 'Лексика', text: 'Mia borrowed a book from the library. She will return it on Friday.', prompt: 'Что значит borrowed в этом предложении?', options: ['Купила', 'Взяла на время', 'Написала'], correct: 1, explanation: 'Borrow — взять на время; return — вернуть.' },
 { skill: 'Грамматика', text: 'Yesterday, Sam ___ the last page and closed the book.', prompt: 'Выбери форму слова.', options: ['reads', 'reading', 'read'], correct: 2, explanation: 'Yesterday задаёт прошлое: read — форма прошедшего времени (на письме совпадает с начальной).' },
 { skill: 'Понимание текста', text: 'Nina planned to walk to the station. When she saw the heavy rain, she called a taxi instead. She arrived before the train left.', prompt: 'Почему Нина вызвала такси?', options: ['Начался сильный дождь', 'Поезд уже уехал', 'Она не знала дорогу'], correct: 0, explanation: 'Решение поменялось после того, как Нина увидела сильный дождь.' },
 { skill: 'Лексика', text: 'The instructions seemed confusing at first, but Leo eventually figured out how to open the box.', prompt: 'Что Лео в конце концов сделал?', options: ['Отказался открывать коробку', 'Написал новую инструкцию', 'Разобрался, как открыть коробку'], correct: 2, explanation: 'Figure out — разобраться, понять, как что-то сделать.' },
 { skill: 'Грамматика', text: 'If I had known the shop was closed, I would have stayed at home.', prompt: 'Что следует из этой фразы?', options: ['Говорящий заранее знал о закрытии', 'Говорящий не знал о закрытии', 'Говорящий собирается остаться дома завтра'], correct: 1, explanation: 'Условие had known описывает то, чего не произошло в прошлом.' },
 { skill: 'Понимание текста', text: 'Although the new reading room was smaller than the old one, Elena preferred it. The windows faced a quiet garden, and there was no traffic noise. She rarely noticed how little space it had.', prompt: 'Какой вывод лучше всего подтверждается текстом?', options: ['Для Елены тишина важнее размера комнаты', 'Елена предпочитает большие комнаты', 'Елена перестала пользоваться читальным залом'], correct: 0, explanation: 'Несмотря на меньший размер, Елена выбрала комнату из-за спокойной обстановки.' },
] as const;
export function assessReading(answers: number[]) {
 if (answers.length !== questions.length || answers.some((answer, i) => !Number.isInteger(answer) || answer < -1 || answer >= questions[i].options.length)) throw new Error('Ответь на все задания.');
 const score = answers.filter((answer, i) => answer === questions[i].correct).length;
 // A complex-reading suggestion needs evidence from both later grammar and
 // inference tasks, not just a lucky total from the easier items.
 const band: ReadingBand = score >= 5 && answers[4] === questions[4].correct && answers[5] === questions[5].correct ? 'independent' : score >= 3 ? 'supported' : 'start';
 return { score, band };
}
export async function saveReadingProfile(answers: number[], genre: string, format: ReadingProfile['format'], store: LocalDatabase, length: NonNullable<ReadingProfile['length']> = 'any') {
 if (!['any', 'stories', 'continuous'].includes(format) || genre.length > 80 || !['any', 'shorter', 'longer'].includes(length)) throw new Error('Проверь параметры подбора.');
 const profile: ReadingProfile = { id: 'reading', version: placementVersion, completedAt: new Date().toISOString(), answers: [...answers], ...assessReading(answers), genre, format, length };
 await store.readingProfiles.put(profile); return profile;
}
export interface ReadingGuide { bookId: string; version: string; difficulty: 'supported' | 'independent'; format: 'stories' | 'continuous'; reason: string; wordCount: number; chapter: number; paragraph: string; sample: string }
export const readingGuides = guides as ReadingGuide[];
export function recommendReading(books: Book[], profile: Pick<ReadingProfile, 'band' | 'genre' | 'format' | 'length'>) {
 const target = profile.band === 'independent' ? 'independent' : 'supported';
 return readingGuides.flatMap(guide => {
  const book = books.find(book => book.id === guide.bookId && book.version === guide.version && book.language === 'en' && book.kind === 'full');
  if (!book) return [];
  const penalty = (guide.difficulty === target ? 0 : 5) + (profile.genre && book.genre !== profile.genre ? 3 : 0) + (profile.format !== 'any' && profile.format !== guide.format ? 6 : 0) + (profile.length && profile.length !== 'any' && (profile.length === 'shorter') !== (guide.wordCount <= 60000) ? 6 : 0);
  return [{ book, guide, penalty }];
 }).sort((a,b) => a.penalty - b.penalty || a.book.id.localeCompare(b.book.id)).slice(0, 3);
}
