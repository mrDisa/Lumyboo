"""Pinned plain-text editions. Proposals never constitute publication approval."""
import hashlib
import re


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def body_blocks(raw, encoding='utf-8-sig'):
    text = raw.decode(encoding).lstrip('\ufeff').replace('\r\n', '\n').replace('\r', '\n')
    marker = r'^\*\*\*[ \t]*%s OF (?:THE|THIS) PROJECT GUTENBERG[\s\S]{0,400}?\*\*\*[ \t]*(?:\n|$)'
    start = list(re.finditer(marker % 'START', text, re.M | re.I))
    end = list(re.finditer(marker % 'END', text, re.M | re.I))
    if (not start or not end or start[-1].end() >= end[0].start()
            or (len(start) > 1 and start[0].group() == start[-1].group())):
        raise ValueError('Missing or ambiguous Gutenberg body boundaries')
    # Some mirrors wrap a legacy edition in a new numeric envelope. All starts
    # must precede all ends; concatenated or truncated books still fail closed.
    body = text[start[-1].end():end[0].start()].strip()
    legacy_end = re.search(r'^End of (?:the )?Project Gutenberg(?:(?:[’\']s)?\s+(?:EBook|Etext)\b|[’\']s[ \t]+)', body, re.M | re.I)
    if legacy_end:
        body = body[:legacy_end.start()].rstrip()
    notes = re.search(r'^\s*[_\[]?Transcriber[’\']?s? Notes?[_\]]?\s*[:.]?\s*$', body, re.M | re.I)
    if notes:
        body = body[:notes.start()].rstrip()
    def caption(match):
        value = (match.group(1) or '').strip()
        if not value or re.fullmatch(r'(?:Cover|Frontispiece|Titlepage|\d+\.\w+\s+Tailpiece)', value, re.I):
            return ''
        return value
    body = re.sub(r'\[Illustration(?::([\s\S]*?))?\]', caption, body)
    blocks = [b.strip('\n') for b in re.split(r'\n[ \t]*\n+', body) if b.strip()]
    while blocks and re.match(r'^(?:Produced by|E-text prepared by|Etext prepared by)\b', blocks[0], re.I):
        blocks.pop(0)
    if any('this audio reading' in b.lower() for b in blocks[:10]):
        raise ValueError('Audio README is not a literary text')
    if not blocks:
        raise ValueError('Empty Gutenberg literary body')
    return blocks


def propose(blocks):
    """Suggest section starts and verse layout for a reviewer, without a clearance."""
    candidates = []
    for i, block in enumerate(blocks):
        label = ' '.join(block.split())
        if len(label) <= 180 and (re.match(r'^(?:chapter|book|part|letter)\s+(?:[ivxlcdm]+|\d+)\b', label, re.I)
                                  or re.fullmatch(r'[IVXLCDM]{1,12}\.?', label)):
            candidates.append(i)
    # A repeated TOC heading precedes the corresponding literary chapter.
    last = {' '.join(blocks[i].split()).casefold(): i for i in candidates}
    starts = [i for i in candidates if last[' '.join(blocks[i].split()).casefold()] == i]
    # Keep adjacent part and chapter labels together rather than invent empty chapters.
    starts = [i for i in starts if i == len(blocks) - 1 or i + 1 not in starts]
    starts = [i for i in starts if i > 0 and i < len(blocks) - 1]
    lines = []
    for i, block in enumerate(blocks):
        rows = block.splitlines()
        if len(rows) >= 2 and (sum(bool(re.match(r'^\s{2,}\S', r)) for r in rows) >= len(rows) / 2
                               or (len(rows) >= 3 and max(map(len, rows)) < 55)):
            lines.append(i)
    return starts, lines


def normalize(raw, book, source, license_text):
    if digest(raw) != source.get('sha256'):
        raise ValueError('Gutenberg source differs from reviewed SHA-256')
    blocks = body_blocks(raw, source.get('encoding', 'utf-8-sig'))
    plain = lambda value: ' '.join(value.split())
    if digest('\n\n'.join(map(plain, blocks)).encode()) != source.get('bodySha256'):
        raise ValueError('Gutenberg literary body differs from review')
    starts = source.get('chapterStarts')
    line_blocks = source.get('lineBlocks')
    if (not isinstance(starts, list) or not isinstance(line_blocks, list)
            or any(type(i) is not int for i in starts + line_blocks)
            or starts != sorted(set(starts)) or line_blocks != sorted(set(line_blocks))
            or any(not 0 < i < len(blocks) - 1 for i in starts)
            or any(not 0 <= i < len(blocks) for i in line_blocks)):
        raise ValueError('Invalid reviewed section or line layout')
    if digest(license_text.encode()) != source.get('licenseSha256'):
        raise ValueError('Gutenberg license differs from review')
    notice = source.get('notice')
    if not isinstance(notice, str) or not 100 <= len(notice) <= 2000:
        raise ValueError('Missing required source notice')
    chapters = []
    cuts = [0, *starts, len(blocks)]
    for begin, end in zip(cuts, cuts[1:]):
        number = len(chapters) + 1
        heading = plain(blocks[begin]) if begin else book['title']
        first = begin + 1 if begin else begin
        paragraphs = []
        for index in range(first, end):
            text = '\n'.join(line.strip() for line in blocks[index].splitlines()) if index in line_blocks else plain(blocks[index])
            paragraphs.append({'id': f'ch-{number}-p-{len(paragraphs) + 1}', 'text': text})
        if not paragraphs:
            raise ValueError('Empty Gutenberg section')
        chapters.append({'id': f'ch-{number}', 'title': heading, 'paragraphs': paragraphs})
    # Every source block is represented exactly once, in its original order.
    reconstructed = []
    for i, chapter in enumerate(chapters):
        if i:
            reconstructed.append(chapter['title'])
        reconstructed.extend(plain(p['text']) for p in chapter['paragraphs'])
    if reconstructed != list(map(plain, blocks)):
        raise ValueError('Literary text was dropped, duplicated or reordered')
    return {'id': book['id'], 'version': book['version'], 'chapters': chapters,
            'sourceLicense': {'notice': notice, 'terms': license_text, 'originalUrl': source['url']}}
