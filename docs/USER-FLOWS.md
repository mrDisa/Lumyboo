# Core reader journeys

The MVP follows one path: choose a suitable book → sample → read → understand/save words → continue later. Keep the Blanc/Noir design and compact desktop phone frame.

## First visit and assessment

Open `/app` with no reading position: show level assessment and the alternative of choosing a book directly. Do not select an arbitrary classic or show empty reading statistics as the primary action.

Start the assessment, answer several items, leave or reload: Home offers the saved draft; the assessment resumes at the saved step. A completed assessment shows the level and book choices, with detailed scores available on expansion. A retake does not replace the previous completed result until the new result is saved successfully.

For A1–B1 or an uncertain result, explain that the current originals are harder. Do not label a C1 classic as a suitable starting book. No graded beginner books are currently available.

## Choosing a book

The profile keeps a compact reading-level row; book recommendations belong in the catalogue. The catalogue opens “For you” for a completed, consistent level; only suitable editions appear there. Without a level it opens all books. Other levels and genres are optional, expandable filters with accessible toggle buttons. A manual search or filter switches from the personal selection to the full catalogue. An empty query result suggests adjusting filters; only a genuinely absent catalogue level should say that books for that level do not exist. Resetting filters restores the list.

The book page shows its editorial difficulty, an expandable sample and the reading action before the long source notice. Read the sample before committing to a difficult book. Opening a sample does not overwrite the reading position. Existing readers see “Continue reading”.

## Reading and returning

Change chapter, add a bookmark, then use “Save and exit”. Saving errors must remain recoverable through the existing retry/local-save flow. After successful exit, both guest and account readers return to Home. Home places a compact saved-book card and its single continuation action first. A small daily summary follows; only due review appears as an extra action. Catalogue browsing, vocabulary and profile are navigation destinations, not duplicated content feeds. Recommendations stay in the catalogue and detailed progress/goal editing stays in the profile. Without a position, Home offers one starting action chosen from a saved assessment draft, a completed level or a first assessment.

Reload Home and continue: the latest valid position for the current owner is used. A pending storage read must show loading rather than treat the reader as a new user; storage failures offer retry. Never render retained positions from another owner.

## Words and review

Tap a word or select a phrase, save it, enter a personal translation, then choose “Want to learn” directly in the reader. Close the card to continue reading. Automatic translation is conditional on the configured service; unavailable translation must not look like a broken or missing button.

Open vocabulary from Home: signed-in users start in their account vocabulary, signed-out users in guest vocabulary. The explicit guest/account switch remains available after sign-in. Changing accounts resets the selected scope and editor state. Pending or failed authentication must not silently open guest vocabulary as if it were the account result.

Reveal a review answer, rate it, finish or leave the session. Saved drafts, translations, scheduling, reading positions and bookmarks must survive reload under the existing local persistence rules. Guest/account dictionaries remain separate and local; these journeys do not imply cloud vocabulary sync.

## Verification

Focused automated checks: `npm run test -w apps/web -- src/pages/Library.test.tsx src/pages/Vocabulary.test.tsx src/lib/reader-phrases.test.ts src/components/TodayPlan.test.tsx`. Keep migration, translation and review persistence checks at integration milestones.

Browser acceptance: run the journeys above in Blanc and Noir, at desktop and 320 px; inspect focus, scrolling, modal closing and primary-action visibility. Use a separate localhost origin for test data. Physical iPhone/Android, HTTPS, real accounts and actual translation service availability require their own acceptance; localhost checks do not substitute for them.
