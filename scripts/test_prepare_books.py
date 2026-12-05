import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from import_batch import (Downloader, clearance_blockers, digest, import_book, json_bytes,
                          reviewed_cover_bytes, staged_bytes, prepare, publish, fingerprint, literary_range)
from import_epub import inspect_epub, normalize
from prepare_books import prepare_inputs, source_url


def epub(path, title='A <small> story', script=False):
    with zipfile.ZipFile(path, 'w') as archive:
        files = {
            'mimetype': 'application/epub+zip',
            'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
            'OPS/book.opf': f'''<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata>
                <dc:title>{title.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')}</dc:title>
                <dc:creator>Test Author</dc:creator><dc:language>en</dc:language><dc:date>2005-01-31</dc:date>
                <meta name="cover" content="cover"/></metadata><manifest>
                <item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>
                <item id="page" href="cover.xhtml" media-type="application/xhtml+xml"/>
                <item id="c" href="story.xhtml" media-type="application/xhtml+xml"/>
                <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
                </manifest><spine><itemref idref="page"/><itemref idref="c"/><itemref idref="nav"/></spine></package>''',
            'OPS/cover.jpg': b'\xff\xd8\xffcandidate',
            'OPS/cover.xhtml': '<!DOCTYPE html><html><body><svg xmlns="http://www.w3.org/2000/svg"><image href="cover.jpg"/></svg></body></html>',
            'OPS/story.xhtml': '<html><body><h1>Chapter One</h1><p>First paragraph.</p><div><img src="cover.jpg"/>After the picture.</div><h2>A second heading</h2><p>Last paragraph.</p>' + ('<script>bad()</script>' if script else '') + '</body></html>',
            'OPS/nav.xhtml': '<html><body><h1>Contents</h1><p>Navigation, not story.</p></body></html>',
        }
        for name, body in files.items():
            archive.writestr(name, body)
    return path


class IntakeTests(unittest.TestCase):
    def test_batch_is_reviewable_and_deduplicated_with_no_public_writes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); first = epub(root / 'one.epub'); second = root / 'copy.epub'; second.write_bytes(first.read_bytes())
            output = root / '.content-staging/qa'
            broken = root / 'broken.epub'; broken.write_bytes(b'Not a ZIP archive')
            report = prepare_inputs([str(first), str(second), str(broken)], output, 'qa', Downloader(root / 'cache', True), root)
            self.assertEqual(report['summary'], {'review': 1, 'failed': 1, 'duplicate': 1})
            row = report['books'][0]
            self.assertEqual(row['last'], 'Last paragraph.')
            self.assertIn('First paragraph.', (output / row['preview']).read_text())
            self.assertNotIn('<small>', (output / 'report.html').read_text())
            self.assertIn('&lt;small&gt;', (output / 'report.html').read_text())
            self.assertFalse((root / 'apps').exists())
            selection = json.loads((output / 'draft-selection.json').read_text()); b = selection['books'][0]
            self.assertFalse(b['review']['rightsApproved']); self.assertFalse(b['review']['textApproved']); self.assertFalse(b['cover']['approved'])
            self.assertEqual(b['year'], '')  # EPUB release date is not a print publication year.
            self.assertNotIn('minLevel', b); self.assertNotIn('originalLanguage', b)
            self.assertIn('rights-translation-unknown', clearance_blockers(selection, b))
            self.assertIn('rights-review', clearance_blockers(selection, b))
            self.assertIn('documented-source-url', clearance_blockers(selection, b))
            content, _ = import_book(b, Downloader(root / 'cache', True), root)
            self.assertEqual(json_bytes(content), (output / b['id'] / 'book.json').read_bytes())
            cover = {**b['cover'], 'url': 'https://example.org/source.epub'}
            self.assertEqual(reviewed_cover_bytes(cover, None, root), b'\xff\xd8\xffcandidate')
            (output / b['id'] / 'source.epub').write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'SHA-256'):
                import_book(b, None, root)

    def test_reviewed_snapshot_can_use_existing_prepare_and_publish_without_reentry(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); path = epub(root / 'book.epub'); downloader = Downloader(root / 'cache', True)
            output = root / '.content-staging/qa'
            prepare_inputs([str(path)], output, 'qa', downloader, root)
            selection = json.loads((output / 'draft-selection.json').read_text()); b = selection['books'][0]
            b.update(workId=b['id'], genre='Рассказы', year='1900', originalLanguage='en')
            b['source'].update(url='https://example.org/book.epub', edition='Reviewed fixture edition')
            b['cover'].update(approved=True, url='https://example.org/book.epub', sourceUrl='https://example.org/edition', rightsBasis='Fixture cover review')
            b['review'].update(textApproved=True, rightsApproved=True, rightsBasis='Fixture rights review', description='A reviewed story')
            b['clearance']={'original':'author', 'translation':None, 'edition':'edition', 'cover':'cover'}
            common={'status':'approved','basis':'Fixture explicit review','evidence':['https://example.org/edition'], 'reviewer':'test','reviewedAt':'2026-01-01','territories':['RU']}
            registry={'schemaVersion':1,'records':{
                'author':dict(common,kind='original',author=b['author']),
                'edition':dict(common,kind='edition',sourceFingerprint=fingerprint(b['source']),textSha256=b['expectedSha256'],contributors=['author',None]),
                'cover':dict(common,kind='printed-cover',coverFingerprint=fingerprint(b['cover']))}}
            self.assertEqual(clearance_blockers(selection,b,registry), [])
            for file in ['apps/web/src/data/catalog.json','services/api/internal/httpapi/catalog.json']:
                p=root/file;p.parent.mkdir(parents=True,exist_ok=True);p.write_text('[]')
            with patch('import_batch.ROOT', root):
                bundle=root/'.content-staging/ready'
                report=prepare(selection,bundle,downloader,registry)
                self.assertEqual(report['summary']['ready'],1)
                self.assertEqual(publish(selection,bundle,'023_fixture',downloader,root,registry),1)
            self.assertEqual((root/'apps/web/public/books'/f'{b["id"]}.json').read_bytes(),(output/b['id']/'book.json').read_bytes())
            self.assertTrue((root/f'apps/web/public/assets/cover-{b["cover"]["id"]}.jpg').exists())

    def test_text_only_preserves_tail_and_headings_and_keeps_default_strict(self):
        with tempfile.TemporaryDirectory() as directory:
            path = epub(Path(directory) / 'book.epub')
            with self.assertRaises(ValueError):
                normalize(path, 'book', '1')
            result = inspect_epub(path, 'book', '1', text_only=True)
            self.assertEqual(len(result['content']['chapters']), 1)
            self.assertEqual([p['text'] for p in result['content']['chapters'][0]['paragraphs']],
                             ['First paragraph.', 'After the picture.', 'A second heading', 'Last paragraph.'])
            self.assertEqual(result['metadata']['date'], ['2005-01-31'])
            self.assertEqual(result['cover']['archivePath'], 'OPS/cover.jpg')
            self.assertTrue(any('изображения' in w for w in result['warnings']))

    def test_line_breaks_and_nested_paragraphs_do_not_merge_or_duplicate_words(self):
        with tempfile.TemporaryDirectory() as directory:
            path=epub(Path(directory)/'book.epub')
            with zipfile.ZipFile(path) as z: files={n:z.read(n) for n in z.namelist()}
            files['OPS/story.xhtml']=b'<html><body><h1>Title</h1><p>First<br/>Second</p><blockquote><p>Nested paragraph.</p></blockquote></body></html>'
            with zipfile.ZipFile(path,'w') as z:
                for name,raw in files.items(): z.writestr(name,raw)
            result=inspect_epub(path,'book','1',True)['content']
            self.assertEqual([p['text'] for p in result['chapters'][0]['paragraphs']],['First\nSecond','Nested paragraph.'])

    def test_legacy_picture_placeholders_do_not_duplicate_text_and_tables_keep_cell_order(self):
        with tempfile.TemporaryDirectory() as directory:
            path=epub(Path(directory)/'book.epub')
            with zipfile.ZipFile(path) as z: files={n:z.read(n) for n in z.namelist()}
            files['OPS/story.xhtml']=b'<html><body><h1>Title</h1><table><tr><td><span id="img_pic.jpg" title="">First paragraph.</span></td><td><p>First paragraph.</p></td></tr><tr><td>Second cell.</td><td><p>Last paragraph.</p></td></tr></table></body></html>'
            with zipfile.ZipFile(path,'w') as z:
                for name,raw in files.items(): z.writestr(name,raw)
            result=inspect_epub(path,'book','1',True)
            self.assertEqual([p['text'] for p in result['content']['chapters'][0]['paragraphs']],['First paragraph.','Second cell.','Last paragraph.'])
            self.assertTrue(any('Табличная' in w for w in result['warnings']))
            with self.assertRaises(ValueError): normalize(path,'book','1')

    def test_unsafe_book_does_not_prevent_other_books_being_prepared(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); bad = epub(root / 'bad.epub', script=True); good = epub(root / 'good.epub')
            report = prepare_inputs([str(bad), str(good)], root / '.content-staging/qa', 'qa', None, root)
            self.assertEqual(report['summary']['failed'], 1); self.assertEqual(report['summary']['review'], 1)
            self.assertIn('script', report['books'][0]['error'])

    def test_https_download_uses_http1_and_caches_one_complete_response(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory); path=epub(root/'book.epub'); downloader=Downloader(root/'cache')
            def fetch(command, check):
                self.assertIn('--http1.1',command)
                self.assertIn('--proto-redir',command)
                Path(command[command.index('--output')+1]).write_bytes(path.read_bytes())
            with patch('subprocess.run',side_effect=fetch) as run:
                self.assertEqual(downloader.get('https://example.org/book.epub'),path.read_bytes())
                self.assertEqual(downloader.get('https://example.org/book.epub'),path.read_bytes())
            self.assertEqual(run.call_count,1)
            self.assertEqual(downloader.stats['downloads'],1)
            self.assertEqual(downloader.stats['cacheHits'],1)

    def test_remote_epub_is_downloaded_once_then_offline_cache_reused(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); path = epub(root / 'book.epub'); url = source_url('https://www.gutenberg.org/ebooks/123')
            downloader = Downloader(root / 'cache', True); (downloader.cache / digest(url.encode())).write_bytes(path.read_bytes())
            with patch('subprocess.run', side_effect=AssertionError('Network must not be used')):
                first = prepare_inputs(['https://www.gutenberg.org/ebooks/123'], root / '.content-staging/qa', 'qa', downloader, root)
                second = prepare_inputs([url], root / '.content-staging/qa', 'qa', downloader, root)
            self.assertEqual(first['books'][0]['id'], second['books'][0]['id'])
            self.assertEqual(first['summary']['failed'], 0)
            self.assertEqual(downloader.stats['cacheHits'], 2)
            b = json.loads((root / '.content-staging/qa/draft-selection.json').read_text())['books'][0]
            self.assertEqual(b['source']['url'], url)

    def test_private_output_and_local_snapshot_cannot_escape_staging(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); path = epub(root / 'book.epub')
            with self.assertRaisesRegex(ValueError, 'Output'):
                prepare_inputs([str(path)], root / 'apps/web/public', 'qa', None, root)
            with self.assertRaisesRegex(ValueError, 'inside'):
                staged_bytes('../book.epub', digest(path.read_bytes()), 100000, root)
            (root / '.content-staging').mkdir(); (root / '.content-staging/escape.epub').symlink_to(path)
            with self.assertRaisesRegex(ValueError, 'inside'):
                staged_bytes('.content-staging/escape.epub', digest(path.read_bytes()), 100000, root)

    def test_editorial_range_is_bound_to_unique_paragraphs_and_keeps_source_terms(self):
        content={'id':'book','version':'1','sourceLicense':{'terms':'Keep license'},'chapters':[
            {'id':'ch-1','title':'Front','paragraphs':[{'id':'p1','text':'Modern publisher notice.'},{'id':'p2','text':'Story begins.'}]},
            {'id':'ch-2','title':'Chapter two','paragraphs':[{'id':'p3','text':'Story ends.'},{'id':'p4','text':'Back cover.'}]}]}
        anchors={'firstSha256':digest(b'Story begins.'),'lastSha256':digest(b'Story ends.')}
        result=literary_range(content,anchors,'Story')
        self.assertEqual([p['text'] for c in result['chapters'] for p in c['paragraphs']],['Story begins.','Story ends.'])
        self.assertEqual(result['chapters'][0]['title'],'Story');self.assertEqual(result['sourceLicense'],content['sourceLicense'])
        for invalid in [dict(anchors,firstSha256='0'*64),dict(firstSha256=anchors['lastSha256'],lastSha256=anchors['firstSha256'])]:
            with self.assertRaises(ValueError): literary_range(content,invalid,'Story')
        content['chapters'][1]['paragraphs'].append({'id':'p5','text':'Story begins.'})
        with self.assertRaisesRegex(ValueError,'ambiguous'): literary_range(content,anchors,'Story')

    def test_gutenberg_routes_and_invalid_urls(self):
        self.assertEqual(source_url('https://www.gutenberg.org/ebooks/14848'), 'https://www.gutenberg.org/ebooks/14848.epub3.images')
        self.assertEqual(source_url('https://example.org/book.epub'), 'https://example.org/book.epub')
        for url in ['http://example.org/book.epub', 'file:///tmp/book.epub', 'https://user:password@example.org/book.epub']:
            with self.assertRaises(ValueError): source_url(url)

    def test_gutenberg_notices_are_kept_separate_from_literary_text(self):
        with tempfile.TemporaryDirectory() as directory:
            path = epub(Path(directory) / 'book.epub')
            with zipfile.ZipFile(path) as z: files = {n: z.read(n) for n in z.namelist()}
            files['OPS/book.opf'] = files['OPS/book.opf'].replace(b'<metadata>', b'<metadata><dc:source>https://example.org/book</dc:source>')
            files['OPS/story.xhtml'] = b'<html><body><header id="pg-header" class="pg-boilerplate">Use notice</header><h1>Title</h1><p>Story.</p><footer id="pg-footer" class="pg-boilerplate">Complete license</footer></body></html>'
            with zipfile.ZipFile(path, 'w') as z:
                for name, raw in files.items(): z.writestr(name, raw)
            result = inspect_epub(path, 'book', '1', True)['content']
            self.assertEqual(result['sourceLicense']['terms'], 'Complete license')
            self.assertEqual(result['chapters'][0]['paragraphs'], [{'id':'ch-1-p-1','text':'Story.'}])


if __name__ == '__main__':
    unittest.main()
