import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SourceLicense } from './SourceLicense';

it('shows the notice and keeps full terms immediately accessible as escaped text', () => {
 const markup = renderToStaticMarkup(<SourceLicense notice="Required notice" terms={'Full <script>terms</script>'} originalUrl="https://example.org/book.txt" />);
 expect(markup).toContain('<p>Required notice</p>');
 expect(markup).toContain('<details>');
 expect(markup).toContain('Full &lt;script&gt;terms&lt;/script&gt;');
 expect(markup).not.toContain('<script>');
 expect(markup).toContain('href="https://example.org/book.txt"');
});
