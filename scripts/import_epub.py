#!/usr/bin/env python3
"""Trusted editor CLI: EPUB -> plain-text chapter JSON. Never runs book HTML.
Images, complex layout and footnote navigation are not supported by this first spike.
"""
import argparse
import hashlib
import json
import posixpath
import re
import stat
import zipfile
from pathlib import Path, PurePosixPath
from xml.etree import ElementTree as ET

MAX_ARCHIVE = 20 * 1024 * 1024
MAX_UNPACKED = 64 * 1024 * 1024
MAX_FILE = 8 * 1024 * 1024


def xml(raw):
    raw = re.sub(br'<!DOCTYPE\s+html\s*>', b'', raw, flags=re.I)
    # Legacy Gutenberg EPUB2 uses this standard declaration. Remove only the
    # exact known descriptor; never load its external DTD or allow a subset.
    raw = re.sub(br"<!DOCTYPE\s+html\s+PUBLIC\s+(['\"])-//W3C//DTD XHTML 1\.1//EN\1\s+(['\"])https?://www\.w3\.org/TR/xhtml11/DTD/xhtml11\.dtd\2\s*>", b'', raw, flags=re.I)
    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():
        raise ValueError('DTD and entity declarations are not supported')
    return ET.fromstring(raw)


def resolve(base, relative):
    if not relative or re.search(r'[:\\?#]', relative) or relative.startswith('/'):
        raise ValueError('Only internal relative EPUB paths are supported')
    result = posixpath.normpath(posixpath.join(base, relative))
    if result.startswith('../') or result == '..':
        raise ValueError('Resource escapes archive root')
    return result


def inspect_epub(path, book_id, version, text_only=False):
    """Return text, package metadata and a raster cover candidate for editorial review.

    text_only explicitly omits illustrations/navigation and separates Gutenberg
    notices. Source archives remain necessary for checking completeness/layout.
    """
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,79}', book_id):
        raise ValueError('Invalid book id')
    if Path(path).stat().st_size > MAX_ARCHIVE:
        raise ValueError('Archive is too large')
    with zipfile.ZipFile(path) as archive:
        names = set()
        total = 0
        for info in archive.infolist():
            name = info.filename
            if name in names or name.startswith('/') or '\\' in name or '..' in PurePosixPath(name).parts:
                raise ValueError('Duplicate or unsafe archive path')
            names.add(name)
            if info.flag_bits & 1 or stat.S_ISLNK(info.external_attr >> 16):
                raise ValueError('Encrypted entries and symlinks are not supported')
            total += info.file_size
            if info.file_size > MAX_FILE or total > MAX_UNPACKED or len(names) > 2000:
                raise ValueError('Unpacked EPUB exceeds limits')
        if archive.read('mimetype').strip() != b'application/epub+zip':
            raise ValueError('Not an EPUB archive')
        container = xml(archive.read('META-INF/container.xml'))
        rootfile = container.find('.//{*}rootfile')
        if rootfile is None:
            raise ValueError('Missing package document')
        package_path = resolve('', rootfile.attrib['full-path'])
        package = xml(archive.read(package_path))
        if 'META-INF/encryption.xml' in names:
            raise ValueError('Encrypted EPUB is not supported')
        manifest = {item.attrib['id']: item for item in package.findall('.//{*}manifest/{*}item')}
        metadata_node = package.find('{*}metadata')
        metadata = {}
        if metadata_node is not None:
            for field in ('title', 'creator', 'language', 'date', 'rights', 'source', 'identifier'):
                values = [' '.join(''.join(n.itertext()).split()) for n in metadata_node.findall('{http://purl.org/dc/elements/1.1/}' + field)]
                metadata[field] = [v for v in values if v]
        warnings, chapters, notices = [], [], {}
        cover = None
        cover_id = next((n.attrib.get('content') for n in package.findall('.//{*}meta') if n.attrib.get('name') == 'cover'), None)
        candidates = [i for i in manifest.values() if 'cover-image' in i.attrib.get('properties', '').split()]
        if not candidates and cover_id in manifest:
            candidates = [manifest[cover_id]]
        if candidates:
            item = candidates[0]
            cover_path = resolve(posixpath.dirname(package_path), item.attrib['href'])
            cover_raw = archive.read(cover_path)
            if cover_raw.startswith(b'\xff\xd8\xff'):
                cover = {'bytes': cover_raw, 'extension': 'jpg', 'archivePath': cover_path}
            elif cover_raw.startswith(b'\x89PNG\r\n\x1a\n'):
                cover = {'bytes': cover_raw, 'extension': 'png', 'archivePath': cover_path}
            else:
                warnings.append('Обложка EPUB не является поддерживаемым JPEG/PNG.')
        if cover is None:
            warnings.append('В EPUB не найден кандидат на печатную обложку.')
        else:
            warnings.append('Кандидат на обложку из EPUB: проверить, что это полная печатная обложка, а не рисунок или автогенерация.')
        image_count = 0
        table_count = 0
        block_tags = {'p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'div', 'section', 'article'}
        local = lambda node: node.tag.rsplit('}', 1)[-1].lower()
        for ref in package.findall('.//{*}spine/{*}itemref'):
            if ref.attrib.get('linear', 'yes') == 'no':
                warnings.append('Нелинейный документ EPUB не включён: проверить примечания и приложения.')
                continue
            item = manifest[ref.attrib['idref']]
            if text_only and 'nav' in item.attrib.get('properties', '').split():
                warnings.append('Навигационное оглавление EPUB отделено от текста.')
                continue
            if item.attrib.get('media-type') != 'application/xhtml+xml':
                raise ValueError('Spine must contain XHTML text')
            chapter_path = resolve(posixpath.dirname(package_path), item.attrib['href'])
            document = xml(archive.read(chapter_path))
            body = document.find('.//{*}body')
            if body is None:
                raise ValueError('Missing chapter body')
            unsupported = {'script', 'iframe', 'object', 'embed', 'img', 'svg', 'math', 'audio', 'video', 'table'}
            for el in body.iter():
                tag = local(el)
                if tag in unsupported and not (text_only and tag in {'img', 'svg', 'table'}):
                    raise ValueError(f'Unsupported chapter element: {tag}')
            if text_only:
                table_count += sum(local(el) == 'table' for el in body.iter())
                for parent in list(body.iter()):
                    for child in list(parent):
                        tag = local(child)
                        service = child.attrib.get('id') in {'pg-header', 'pg-footer'} and 'pg-boilerplate' in child.attrib.get('class', '').split()
                        if service:
                            notices[child.attrib['id']] = ' '.join(''.join(child.itertext()).split())
                        image_description = tag == 'span' and child.attrib.get('id', '').startswith('img_')
                        if service or tag in {'img', 'svg'} or image_description:
                            if tag in {'img', 'svg'} or image_description:
                                image_count += 1
                            # Preserve text following an omitted illustration.
                            tail = child.tail or ''
                            index = list(parent).index(child)
                            if index:
                                previous = list(parent)[index - 1]
                                previous.tail = (previous.tail or '') + tail
                            else:
                                parent.text = (parent.text or '') + tail
                            parent.remove(child)
            number = len(chapters) + 1
            headings = [el for el in body.iter() if local(el) in ('h1', 'h2') and ''.join(el.itertext()).strip()]
            title = ' '.join(''.join(headings[0].itertext()).split()) if headings else f'Глава {number}'
            paragraphs = []

            def node_text(node):
                if local(node) == 'br':
                    return '\n'
                return (node.text or '') + ''.join(node_text(child) + (child.tail or '') for child in node)

            def append(text, lines=False):
                text = '\n'.join(' '.join(line.split()) for line in text.strip().splitlines()) if lines else ' '.join(text.split())
                if text:
                    paragraphs.append({'id': f'ch-{number}-p-{len(paragraphs)+1}', 'text': text})

            def collect(node):
                if headings and node is headings[0]:
                    return
                if local(node) in block_tags and not any(local(c) in block_tags for c in node.iter() if c is not node):
                    append(node_text(node), lines=local(node) == 'pre' or any(local(c) == 'br' for c in node.iter()))
                else:
                    append(node.text or '')
                    for child in node:
                        collect(child)
                        append(child.tail or '')

            collect(body)
            if not paragraphs:
                if text_only:
                    warnings.append(f'Документ без текстовых абзацев пропущен: {chapter_path}')
                    continue
                raise ValueError('Chapter has no supported paragraphs')
            chapters.append({'id': f'ch-{number}', 'title': title, 'paragraphs': paragraphs})
        if not chapters:
            raise ValueError('EPUB has no linear chapters')
        content = {'id': book_id, 'version': version, 'chapters': chapters}
        if table_count:
            warnings.append(f'Табличная вёрстка приведена к последовательному тексту: {table_count}. Сверить порядок абзацев и ячеек.')
        if image_count:
            warnings.append(f'Из текста исключены изображения: {image_count}. Сверить смысл и полноту с исходным EPUB.')
        if notices:
            if set(notices) != {'pg-header', 'pg-footer'}:
                raise ValueError('Incomplete Gutenberg redistribution notices')
            urls = metadata.get('source', []) + metadata.get('identifier', [])
            original = next((u for u in urls if u.startswith('https://')), '')
            if not original:
                raise ValueError('Missing Gutenberg source URL')
            content['sourceLicense'] = {'notice': notices['pg-header'], 'terms': notices['pg-footer'], 'originalUrl': original}
            warnings.append('Уведомление и условия Gutenberg вынесены из глав в sourceLicense; проверить их полноту.')
        return {'content': content, 'metadata': metadata, 'cover': cover, 'warnings': list(dict.fromkeys(warnings))}


def normalize(path, book_id, version, text_only=False):
    return inspect_epub(path, book_id, version, text_only)['content']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('epub', type=Path)
    parser.add_argument('--id', required=True)
    parser.add_argument('--version', required=True)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--rights-basis', required=True, help='Editorial record; this CLI does not approve publication rights')
    args = parser.parse_args()
    content = normalize(args.epub, args.id, args.version)
    raw = json.dumps(content, ensure_ascii=False, indent=2).encode()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes(raw)
    print(json.dumps({'id': args.id, 'version': args.version, 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest(), 'rights_status': 'pending', 'rights_basis': args.rights_basis}, ensure_ascii=False))


if __name__ == '__main__':
    main()
