import { Link } from '@tanstack/react-router';
import { useReadingProfile } from '../lib/use-reading-profile';
import { profileLabel, profileLevel, recommendReading } from '../lib/reading-placement';
import type { Book } from '../lib/books';
import { BookCard } from './BookCard';
export function ReadingRecommendations({ books, compact = false }: { books: Book[]; compact?: boolean }) {
 const { profile, checking, unavailable, error } = useReadingProfile();
 if (checking || unavailable) return null;
 const recommendations = profile ? recommendReading(books,profile) : [];
 return <section className="section" aria-label="Твой уровень и книги"><span className="eyebrow muted">Твой английский</span><h2>{profile ? profileLabel(profile) : 'Подберём книгу по уровню'}</h2>{error ? <p role="alert">Не удалось загрузить уровень. Открой оценку и попробуй ещё раз.</p> : <>
 <p className="description">{(profile && profileLevel(profile)) ? profile?.uneven ? 'Ответы неоднородны. Уточни уровень перед выбором сложной книги.' : 'Предварительный уровень чтения · сохранён на устройстве.' : 'Пройди расширенную оценку: лексика, грамматика и понимание текста.'}</p>
 <Link className="secondary section" to="/reading-level">{profile?'Уровень и подбор книг':'Определить уровень · 10–15 минут'}</Link>
 {!compact && recommendations.length > 0 && <><h3 className="section">{recommendations.every(row=>row.tooHard)?'Оригиналы на пробу':'Персональный подбор'}</h3>{recommendations.every(row=>row.tooHard) && <p className="description">{profile?.uneven ? 'До уточнения уровня начни с образца: в каталоге пока только сложные оригиналы.' : 'Книг твоего уровня пока нет. Эти оригиналы сложнее; сначала прочитай образец.'}</p>}<div className="book-grid">{recommendations.map(({book,tooHard})=><div key={book.id}>{tooHard && <p className="reader-note">Сложнее твоего уровня</p>}<BookCard book={book}/></div>)}</div></>}
 </>}</section>;
}
