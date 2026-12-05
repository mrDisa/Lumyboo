import type { Book } from './books';
import type { LocalDatabase } from './db';
import guides from '../data/reading-guides.json';
import { levels, questions, skills, type ReadingLevel } from './placement-questions';
export { levels, questions, skills, levelDescriptions, type ReadingLevel } from './placement-questions';
export const placementVersion = 'reading-v2' as const;
export const bands = { start: 'Первые шаги в чтении', supported: 'Чтение с опорой', independent: 'Готовность к более сложному тексту' };
export type ReadingBand = keyof typeof bands;
export interface ReadingProfile {
 id: 'reading'; version: 'reading-v1' | typeof placementVersion; level?: ReadingLevel; uneven?: boolean; selfLevel?: ReadingLevel | 'unknown'; completedAt: string;
 answers: number[]; score: number; band: ReadingBand; genre: string; format: 'any' | 'stories' | 'continuous'; length?: 'any' | 'shorter' | 'longer';
}
export const legacyQuestions = [
 { skill: 'Лексика', text: 'Mia borrowed a book from the library. She will return it on Friday.', prompt: 'Что значит borrowed в этом предложении?', options: ['Купила', 'Взяла на время', 'Написала'], correct: 1, explanation: 'Borrow — взять на время; return — вернуть.' },
 { skill: 'Грамматика', text: 'Yesterday, Sam ___ the last page and closed the book.', prompt: 'Выбери форму слова.', options: ['reads', 'reading', 'read'], correct: 2, explanation: 'Yesterday задаёт прошлое: read — форма прошедшего времени (на письме совпадает с начальной).' },
 { skill: 'Понимание текста', text: 'Nina planned to walk to the station. When she saw the heavy rain, she called a taxi instead. She arrived before the train left.', prompt: 'Почему Нина вызвала такси?', options: ['Начался сильный дождь', 'Поезд уже уехал', 'Она не знала дорогу'], correct: 0, explanation: 'Решение поменялось после того, как Нина увидела сильный дождь.' },
 { skill: 'Лексика', text: 'The instructions seemed confusing at first, but Leo eventually figured out how to open the box.', prompt: 'Что Лео в конце концов сделал?', options: ['Отказался открывать коробку', 'Написал новую инструкцию', 'Разобрался, как открыть коробку'], correct: 2, explanation: 'Figure out — разобраться, понять, как что-то сделать.' },
 { skill: 'Грамматика', text: 'If I had known the shop was closed, I would have stayed at home.', prompt: 'Что следует из этой фразы?', options: ['Говорящий заранее знал о закрытии', 'Говорящий не знал о закрытии', 'Говорящий собирается остаться дома завтра'], correct: 1, explanation: 'Условие had known описывает то, чего не произошло в прошлом.' },
 { skill: 'Понимание текста', text: 'Although the new reading room was smaller than the old one, Elena preferred it. The windows faced a quiet garden, and there was no traffic noise. She rarely noticed how little space it had.', prompt: 'Какой вывод лучше всего подтверждается текстом?', options: ['Для Елены тишина важнее размера комнаты', 'Елена предпочитает большие комнаты', 'Елена перестала пользоваться читальным залом'], correct: 0, explanation: 'Несмотря на меньший размер, Елена выбрала комнату из-за спокойной обстановки.' },
] as const;
export interface ReadingDraft {
 id: 'active'; version: typeof placementVersion; answers: (number | null)[]; step: number; selfLevel: ReadingLevel | 'unknown'; genre: string; format: ReadingProfile['format']; length: NonNullable<ReadingProfile['length']>;
}
function validAnswers(answers: (number | null)[], partial = false) {
 return answers.length === questions.length && answers.every((answer, i) => partial && answer === null || typeof answer === 'number' && Number.isInteger(answer) && answer >= -1 && answer < questions[i].options.length);
}
export function assessReading(answers: number[]) {
 if (!validAnswers(answers)) throw new Error('Ответь на все задания.');
 const score = answers.filter((answer, i) => answer === questions[i].correct).length;
 const byLevel = levels.slice(1).map(level => ({ level: level as ReadingLevel, correct: questions.filter((q,i) => q.level === level && answers[i] === q.correct).length }));
 let level: ReadingLevel = 'pre-A1';
 for (const result of byLevel) { if (result.correct < 5) break; level = result.level; }
 const uneven = byLevel.some(result => levels.indexOf(result.level) > levels.indexOf(level) + 1 && result.correct >= 5);
 const bySkill = skills.map(skill => ({ skill, correct: questions.filter((q,i) => q.skill === skill && answers[i] === q.correct).length, total: questions.filter(q => q.skill === skill).length }));
 const band: ReadingBand = levels.indexOf(level) >= 4 ? 'independent' : levels.indexOf(level) >= 2 ? 'supported' : 'start';
 return { score, band, level, uneven, byLevel, bySkill };
}
export function isCurrentProfile(profile: ReadingProfile): boolean { return profile.version === placementVersion && !!profile.level && levels.includes(profile.level); }
export function profileLevel(profile: ReadingProfile) { return isCurrentProfile(profile) ? profile.level! : undefined; }
export function profileLabel(profile: ReadingProfile) { if (profileLevel(profile) && profile.uneven) return 'Уровень требует уточнения'; return profileLevel(profile) ? `${profile.level === 'pre-A1' ? 'До A1' : profile.level} · чтение${profile.uneven ? ', нужно уточнить' : ', предварительно'}` : 'Прежняя короткая оценка'; }
export async function saveReadingDraft(draft: ReadingDraft, store: LocalDatabase) {
 if (draft.version !== placementVersion || !validAnswers(draft.answers, true) || !Number.isInteger(draft.step) || draft.step < -1 || draft.step > questions.length || !['unknown', ...levels].includes(draft.selfLevel)) throw new Error('Не удалось сохранить прохождение.');
 await store.readingDrafts.put(draft);
}
export async function saveReadingProfile(answers: number[], genre: string, format: ReadingProfile['format'], store: LocalDatabase, length: NonNullable<ReadingProfile['length']> = 'any', selfLevel: ReadingDraft['selfLevel'] = 'unknown') {
 if (!['any', 'stories', 'continuous'].includes(format) || genre.length > 80 || !['any', 'shorter', 'longer'].includes(length) || !['unknown', ...levels].includes(selfLevel)) throw new Error('Проверь параметры подбора.');
 const { byLevel: _levels, bySkill: _skills, ...assessment } = assessReading(answers);
 const profile: ReadingProfile = { id: 'reading', version: placementVersion, completedAt: new Date().toISOString(), answers: [...answers], ...assessment, genre, format, length, selfLevel };
 await store.transaction('rw', store.readingProfiles, store.readingDrafts, async () => { await store.readingProfiles.put(profile); await store.readingDrafts.delete('active'); });
 return profile;
}
export interface ReadingGuide { bookId: string; version: string; difficulty: 'supported' | 'independent'; minLevel: Exclude<ReadingLevel, 'pre-A1'>; maxLevel: Exclude<ReadingLevel, 'pre-A1'>; format: 'stories' | 'continuous'; reason: string; wordCount: number; chapter: number; paragraph: string; sample: string }
export const readingGuides = guides as ReadingGuide[];
export function recommendReading(books: Book[], profile: Pick<ReadingProfile, 'band' | 'genre' | 'format' | 'length' | 'level' | 'version'>) {
 const target = profile.band === 'independent' ? 'independent' : 'supported';
 const level = profile.version === placementVersion ? profile.level : undefined;
 return readingGuides.flatMap(guide => {
  const book = books.find(book => book.id === guide.bookId && book.version === guide.version && book.language === 'en' && book.kind === 'full');
  if (!book) return [];
  const tooHard = !!level && levels.indexOf(guide.minLevel) > levels.indexOf(level);
  const penalty = (level ? (tooHard ? 100 + (levels.indexOf(guide.minLevel) - levels.indexOf(level)) * 20 : (levels.indexOf(level) - levels.indexOf(guide.minLevel)) * 10) : guide.difficulty === target ? 0 : 5) + (profile.genre && book.genre !== profile.genre ? 3 : 0) + (profile.format !== 'any' && profile.format !== guide.format ? 6 : 0) + (profile.length && profile.length !== 'any' && (profile.length === 'shorter') !== (guide.wordCount <= 60000) ? 6 : 0);
  return [{ book, guide, penalty, tooHard }];
 }).sort((a,b) => a.penalty - b.penalty || a.book.id.localeCompare(b.book.id)).slice(0, 3);
}

export function bookGuide(book: Pick<Book, 'id' | 'version' | 'language'>) { return book.language === 'en' ? readingGuides.find(guide => guide.bookId === book.id && guide.version === book.version) : undefined; }
export function bookLevelLabel(book: Pick<Book, 'id' | 'version' | 'language'>) { const guide = bookGuide(book); return guide ? guide.minLevel === guide.maxLevel ? guide.minLevel : `${guide.minLevel}–${guide.maxLevel}` : undefined; }

export const bookLevels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export function bookFitsLevel(book: Pick<Book, 'id' | 'version' | 'language'>, level: string) {
 const guide = bookGuide(book);
 const index = bookLevels.indexOf(level as typeof bookLevels[number]);
 return !!guide && index >= 0 && bookLevels.indexOf(guide.minLevel) <= index && bookLevels.indexOf(guide.maxLevel) >= index;
}
