import copy
import unittest
from import_gutenberg import body_blocks, digest, normalize, propose


RAW = b'''*** START OF THE PROJECT GUTENBERG EBOOK 1 ***

Title

CHAPTER I

First paragraph with all of its words.

    First verse line
    Second verse line

CHAPTER II

Last paragraph. [1]

[1] An original annotation.

*** END OF THE PROJECT GUTENBERG EBOOK 1 ***
'''


class GutenbergTests(unittest.TestCase):
    def setup_source(self):
        blocks = body_blocks(RAW)
        starts, lines = propose(blocks)
        return {'url': 'https://example.org/1.txt', 'sha256': digest(RAW),
                'bodySha256': digest('\n\n'.join(' '.join(b.split()) for b in blocks).encode()),
                'chapterStarts': starts, 'lineBlocks': lines,
                'notice': 'Required redistribution notice. ' * 5,
                'licenseSha256': digest(b'Full license')}

    def test_preserves_every_word_verse_annotation_and_complete_license(self):
        result = normalize(RAW, {'id': 'book', 'version': '1', 'title': 'Title'}, self.setup_source(), 'Full license')
        self.assertEqual(len(result['chapters']), 3)
        texts = [p['text'] for c in result['chapters'] for p in c['paragraphs']]
        self.assertIn('First verse line\nSecond verse line', texts)
        self.assertIn('[1] An original annotation.', texts)
        self.assertEqual(result['sourceLicense']['terms'], 'Full license')

    def test_truncated_or_duplicated_body_is_rejected(self):
        for raw in [RAW.split(b'*** END')[0], RAW + RAW]:
            with self.assertRaisesRegex(ValueError, 'boundaries'):
                body_blocks(raw)

    def test_wrapped_marker_double_bom_and_legacy_envelope_keep_literature_only(self):
        raw = ('\ufeff\ufeff*** START OF THE PROJECT GUTENBERG EBOOK A LONG\n'
               'TITLE ***\n\nProduced by Volunteer\n\nTitle\n\nActual story.\n\n'
               'End of the Project Gutenberg EBook of A Long Title\n\nService footer\n\n'
               '*** END OF THE PROJECT GUTENBERG EBOOK A LONG\nTITLE ***\n').encode()
        self.assertEqual(body_blocks(raw), ['Title', 'Actual story.'])

    def test_legacy_possessive_footer_without_ebook_keeps_the_final_story_paragraph(self):
        raw = RAW.replace(b"*** END OF THE PROJECT GUTENBERG EBOOK 1 ***",
                          b"End of Project Gutenberg's The Story of Miss Moppet, by Beatrix Potter\n\n"
                          b"*** END OF THE PROJECT GUTENBERG EBOOK 1 ***")
        self.assertEqual(body_blocks(raw), body_blocks(RAW))
        self.assertEqual(body_blocks(raw)[-1], '[1] An original annotation.')

    def test_changed_source_body_license_and_invalid_sections_fail_closed(self):
        for key, value in [('sha256', '0' * 64), ('bodySha256', '0' * 64),
                           ('licenseSha256', '0' * 64), ('chapterStarts', [2, 1]),
                           ('chapterStarts', [True]), ('lineBlocks', [9999]), ('notice', '')]:
            source = copy.deepcopy(self.setup_source()); source[key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                normalize(RAW, {'id': 'book', 'version': '1', 'title': 'Title'}, source, 'Full license')


if __name__ == '__main__':
    unittest.main()
