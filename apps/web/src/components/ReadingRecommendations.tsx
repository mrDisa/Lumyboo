import { Link } from '@tanstack/react-router';
import { useReadingProfile } from '../lib/use-reading-profile';
import { profileLabel, profileLevel, recommendReading } from '../lib/reading-placement';
import type { Book } from '../lib/books';
import { BookCard } from './BookCard';
export function ReadingRecommendations({ books, compact = false }: { books: Book[]; compact?: boolean }) {
 const data = useReadingProfile();
 return <ReadingRecommendationsContent books={books} compact={compact} data={data} />;
}
export function ReadingRecommendationsContent({books,compact=false,data}: {books:Book[];compact?:boolean;data:ReturnType<typeof useReadingProfile>}) {
 const { profile, draft, checking, unavailable, error, loaded } = data;
 if (checking || unavailable) return null;
 if (!loaded) return <p role="status">Загружаем подбор…</p>;
 const recommendations = profile ? recommendReading(books,profile) : [];
 return <section className="section" aria-label="Твой уровень и книги"><span className="eyebrow muted">Твой английский</span><h2>{profile ? profileLabel(profile) : draft ? 'Продолжим оценку?' : 'Начни с подходящей книги'}</h2>{error ? <p role="alert">Не удалось загрузить уровень. Открой оценку и попробуй ещё раз.</p> : <>
 <p className="description">{(profile && profileLevel(profile)) ? profile?.uneven ? 'Ответы неоднородны. Уточни уровень перед выбором сложной книги.' : 'Предварительный уровень чтения · сохранён на устройстве.' : draft ? `Сохранено ответов: ${draft.answers.filter(answer=>answer!==null).length} из 30. Можно продолжить с того же шага.` : 'Узнай свой уровень чтения, выбери книгу из подбора и попробуй первую страницу.'}</p>
 <Link className={profile ? "secondary section" : "primary section"} to="/reading-level">{draft ? 'Продолжить оценку' : profile?'Уровень и подбор книг':'Подобрать книгу · 10–15 минут'}</Link>
 {!profile && <Link className="text-button section" to="/catalog">Выбрать самому без оценки</Link>}
 {!compact && recommendations.length > 0 && <><h3 className="section">{recommendations.every(row=>row.tooHard)?'Оригиналы на пробу':'Персональный подбор'}</h3>{recommendations.every(row=>row.tooHard) && <p className="description">{profile?.uneven ? 'До уточнения уровня начни с образца: в каталоге пока только сложные оригиналы.' : 'Книг твоего уровня пока нет. Эти оригиналы сложнее; сначала прочитай образец.'}</p>}<div className="book-grid">{recommendations.map(({book,tooHard})=><div key={book.id}>{tooHard && <p className="reader-note">Сложнее твоего уровня</p>}<BookCard book={book}/><Link className="text-button" to="/book/$bookId" params={{bookId:book.id}}>Посмотреть образец →</Link></div>)}</div></>}
 </>}</section>;
}
