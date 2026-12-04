import styles from './BookCard.module.css';
import { Link } from '@tanstack/react-router';
import type { Book } from '../lib/books';
import { bookLevelLabel } from '../lib/reading-placement';
import { Cover } from './ui';
import { editionLabel } from '../lib/book-editions';
export function BookCard({ book }: { book: Book }) { return <Link to="/book/$bookId" params={{ bookId: book.id }} className={`book-card ${styles.card}`}><Cover id={book.cover} title={book.title} /><h3 title={book.title}>{book.title}</h3><p>{book.author}</p>{bookLevelLabel(book) && <p className="reader-note">{bookLevelLabel(book)} · ориентир чтения</p>}<p>{book.kind === 'fixture' ? 'Тестовая книга · полный текст' : book.kind === 'full' ? 'Полный текст' : 'Оригинальный фрагмент'}{book.language && ` · ${editionLabel(book)}`}</p></Link>; }
