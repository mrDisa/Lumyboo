export function SourceLicense({ notice, terms, originalUrl }: { notice: string; terms: string; originalUrl: string }) {
 return <section className="source-license" aria-label="Условия источника">
  <p>{notice}</p>
  <details><summary>Полные условия использования</summary><pre>{terms}</pre>
   <a href={originalUrl} target="_blank" rel="noreferrer">Исходный формат книги ↗</a>
  </details>
 </section>;
}
