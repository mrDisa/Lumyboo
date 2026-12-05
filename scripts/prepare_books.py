#!/usr/bin/env python3
"""EPUB paths/HTTPS links -> private draft batch, source snapshots and review report."""
import argparse
import html
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import urlparse
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile

from import_batch import ROOT, Downloader, atomic_write, digest, json_bytes
from import_epub import MAX_ARCHIVE, inspect_epub


def source_url(value):
    parsed = urlparse(value)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('Use a local EPUB path or an HTTPS URL without credentials')
    match = re.fullmatch(r'/ebooks/(\d+)/?', parsed.path)
    if parsed.hostname in {'gutenberg.org', 'www.gutenberg.org'} and match:
        return f'https://www.gutenberg.org/ebooks/{match[1]}.epub3.images'
    return value


def escaped(value):
    return html.escape(str(value), quote=True)


def preview(content, title):
    body = ''.join(f'<section><h2>{escaped(c["title"])}</h2>' + ''.join(
        f'<p>{escaped(p["text"])}</p>' for p in c['paragraphs']) + '</section>' for c in content['chapters'])
    license = content.get('sourceLicense')
    if license:
        body += f'<details><summary>Условия источника</summary><p>{escaped(license["notice"])}</p><p>{escaped(license["terms"])}</p></details>'
    return document(title, '<p><a href="../report.html">← Партия</a></p>' + body)


def document(title, body):
    return ('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src \'self\' data:; style-src \'unsafe-inline\'">'
            f'<title>{escaped(title)}</title><style>body{{font:16px/1.6 system-ui;max-width:920px;margin:32px auto;padding:0 20px;overflow-wrap:anywhere}}'
            'article{border-top:1px solid #ccc;padding:24px 0}img{max-width:120px;max-height:180px;object-fit:contain;float:right;margin:0 0 16px 20px}'
            'section{margin:32px 0}p{white-space:pre-wrap}a{color:#2357a6}li{margin:6px 0}code{background:#eee;padding:2px 6px}</style>'
            f'<h1>{escaped(title)}</h1>{body}</html>').encode()


def prepare_inputs(inputs, output, batch_id, downloader, root=ROOT):
    root, output = Path(root).resolve(), Path(output).resolve()
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,79}', batch_id):
        raise ValueError('Invalid batch id')
    if not output.is_relative_to(root / '.content-staging'):
        raise ValueError('Output must stay inside repository .content-staging/')
    output.mkdir(parents=True, exist_ok=True)
    catalog_path = root / 'apps/web/src/data/catalog.json'
    catalog = json.loads(catalog_path.read_text()) if catalog_path.exists() else []
    published = {b['id'] for b in catalog}
    cover_number = max((b.get('cover', 5) for b in catalog), default=5) + 1
    rows, books, seen = [], [], {}
    for value in inputs:
        row = {'input': value, 'status': 'failed'}
        try:
            remote = bool(urlparse(value).scheme)
            if remote:
                url = source_url(value)
                raw = downloader.get(url, MAX_ARCHIVE)
            else:
                path = Path(value)
                if path.stat().st_size > MAX_ARCHIVE:
                    raise ValueError('Archive is too large')
                raw = path.read_bytes()
                url = ''
            sha = digest(raw)
            if sha in seen:
                row.update(status='duplicate', duplicateOf=seen[sha])
                rows.append(row)
                continue
            # Content identity is independent of path, link aliases and filenames.
            book_id = 'epub-' + sha[:16]
            result = inspect_epub_bytes(raw, book_id)
            metadata = result['metadata']
            title = next(iter(metadata.get('title', [])), '')
            author = '; '.join(metadata.get('creator', []))
            source = {'type': 'epub', 'url': url, 'sha256': sha, 'textOnly': True,
                      'file': (output / book_id / 'source.epub').relative_to(root).as_posix(),
                      'edition': ''}
            folder = output / book_id
            if folder.is_symlink() or not folder.resolve().is_relative_to(output):
                raise ValueError('Book output cannot be a symlink outside its batch')
            folder.mkdir(exist_ok=True)
            content_raw = json_bytes(result['content'])
            atomic_write(folder / 'source.epub', raw)
            atomic_write(folder / 'book.json', content_raw)
            atomic_write(folder / 'preview.html', preview(result['content'], title or book_id))
            cover = result['cover']
            candidate = {'approved': False}
            if cover:
                name = 'cover.' + cover['extension']
                atomic_write(folder / name, cover['bytes'])
                candidate.update(id=cover_number, url=url, sourceUrl=url, rightsBasis='', archivePath=cover['archivePath'],
                                 sha256=digest(cover['bytes']), file=(folder / name).relative_to(root).as_posix())
                cover_number += 1
            paragraphs = [p['text'] for c in result['content']['chapters'] for p in c['paragraphs']]
            warnings = result['warnings'] + ['Дата EPUB может быть датой оцифровки: год печатного издания не назначен автоматически.',
                'Проверить оригинальный язык, переводчика, права, полноту, жанр и сложность; CEFR автоматически не назначается.']
            identifiers = metadata.get('identifier', [])
            known = [b['id'] for b in catalog if any(re.search(r'/(?:ebooks/)?' + re.escape(b['id'][3:]) + r'(?:\D|$)', u)
                     for u in identifiers) and b['id'].startswith('pg-')]
            if known:
                warnings.append('Это произведение уже есть в каталоге: ' + ', '.join(known) + '. Проверить, нужна ли отдельная редакция.')
            if book_id in published:
                warnings.append('Этот ID уже опубликован; существующее издание нельзя заменять.')
            book = {'id': book_id, 'workId': '', 'title': title, 'author': author, 'genre': '', 'year': '', 'version': '1',
                    'language': next(iter(metadata.get('language', [])), ''), 'source': source,
                    'expectedSha256': digest(content_raw),
                    'review': {'textApproved': False, 'rightsApproved': False, 'rightsBasis': '', 'description': ''},
                    'cover': candidate, 'clearance': {'original': None, 'edition': None, 'cover': None}}
            if result['content'].get('sourceLicense'):
                book['sourceNotice'] = result['content']['sourceLicense']['notice']
                book['licenseUrl'] = result['content']['sourceLicense']['originalUrl']
            books.append(book)
            row.update(status='review', id=book_id, title=title, author=author, metadata=metadata,
                       sha256=digest(content_raw), bytes=len(content_raw), chapters=len(result['content']['chapters']),
                       paragraphs=len(paragraphs), words=len(re.findall(r"\w+(?:['’-]\w+)*", ' '.join(paragraphs))),
                       first=paragraphs[0], last=paragraphs[-1], warnings=warnings,
                       cover=f'{book_id}/cover.{cover["extension"]}' if cover else None,
                       preview=f'{book_id}/preview.html', source=f'{book_id}/source.epub')
            seen[sha] = book_id
        except (ValueError, OSError, LookupError, TypeError, ParseError, BadZipFile, RuntimeError, subprocess.SubprocessError) as error:
            row['error'] = str(error)
        rows.append(row)
    selection = {'schemaVersion': 2, 'id': batch_id, 'targetTerritories': ['RU'],
                 'scope': 'Generated candidates only. No rights, text, cover or reading-level approval.', 'books': books}
    atomic_write(output / 'draft-selection.json', json_bytes(selection))
    report = {'batch': batch_id, 'books': rows,
              'summary': {status: sum(r['status'] == status for r in rows) for status in ('review', 'failed', 'duplicate')}}
    atomic_write(output / 'report.json', json_bytes(report))
    sections = []
    for row in rows:
        if row['status'] != 'review':
            sections.append(f'<article><h2>{escaped(row["input"])}</h2><p>{escaped(row.get("error") or "Дубликат: " + row.get("duplicateOf", ""))}</p></article>')
            continue
        cover_html = f'<img src="{escaped(row["cover"])}" alt="Кандидат на обложку">' if row['cover'] else ''
        sections.append(f'<article>{cover_html}<h2>{escaped(row["title"] or row["id"])}</h2><p>{escaped(row["author"])}</p>'
            f'<p>Разделов: {row["chapters"]} · абзацев: {row["paragraphs"]} · слов: {row["words"]}</p>'
            f'<p><a href="{escaped(row["preview"])}">Читать весь текст</a> · <a href="{escaped(row["source"])}">Исходный EPUB</a></p>'
            f'<p><b>Начало:</b> {escaped(row["first"])}</p><p><b>Конец:</b> {escaped(row["last"])}</p>'
            '<ul>' + ''.join(f'<li>{escaped(w)}</li>' for w in row['warnings']) + '</ul></article>')
    summary = report['summary']
    atomic_write(output / 'report.html', document('Партия ' + batch_id,
        f'<p>На проверке: {summary["review"]} · ошибок: {summary["failed"]} · дублей: {summary["duplicate"]}</p>'
        '<p>Черновики не опубликованы. Метаданные и изображение из EPUB требуют проверки. '
        'Редактируй отдельную копию <code>draft-selection.json</code>: повторный запуск перезаписывает этот черновик и отчёт.</p>' + ''.join(sections)))
    return report


def inspect_epub_bytes(raw, book_id):
    import tempfile
    with tempfile.NamedTemporaryFile(suffix='.epub') as temporary:
        Path(temporary.name).write_bytes(raw)
        return inspect_epub(temporary.name, book_id, '1', text_only=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', nargs='*', help='Local EPUB paths, direct HTTPS EPUB links or Gutenberg /ebooks/ID pages')
    parser.add_argument('--list', type=Path, help='UTF-8 file: one path/link per line, # comments allowed')
    parser.add_argument('--output', type=Path, default=ROOT / '.content-staging/intake')
    parser.add_argument('--batch', default='intake')
    parser.add_argument('--offline', action='store_true')
    args = parser.parse_args()
    inputs = args.inputs + ([line.strip() for line in args.list.read_text().splitlines() if line.strip() and not line.lstrip().startswith('#')] if args.list else [])
    if not inputs:
        parser.error('Supply EPUB paths/links or --list')
    try:
        report = prepare_inputs(inputs, args.output, args.batch, Downloader(ROOT / '.content-staging/cache', args.offline))
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print(json.dumps(report['summary'], ensure_ascii=False))
    print(f'Review: {args.output.resolve() / "report.html"}')
    raise SystemExit(1 if report['summary']['failed'] else 0)


if __name__ == '__main__':
    main()
