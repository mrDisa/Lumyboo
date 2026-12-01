import { useEffect, useRef, type PointerEvent } from 'react';
import type { Chapter } from '../lib/books';
import { pickPhrase, pickWord, type TextPick } from '../lib/reader-phrases';

function paragraphAt(node: Node | null): HTMLElement | null {
 return (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-paragraph]') ?? null;
}
function offsetIn(paragraph: HTMLElement, node: Node, offset: number) {
 const range = document.createRange(); range.selectNodeContents(paragraph); range.setEnd(node, offset);
 return range.toString().length;
}
export function SelectableReaderText({ paragraphs, sans, onPick }: { paragraphs: Chapter['paragraphs']; sans: boolean; onPick: (pick: TextPick | null) => void }) {
 const root = useRef<HTMLDivElement>(null);
 const down = useRef<{ x: number; y: number; time: number } | null>(null);
 useEffect(() => {
  function selectionChanged() {
   const selection = window.getSelection();
   if (!selection || selection.isCollapsed || !selection.rangeCount) return;
   const range = selection.getRangeAt(0); const paragraph = paragraphAt(range.startContainer);
   if (!paragraph || !root.current?.contains(paragraph)) return;
   if (paragraph !== paragraphAt(range.endContainer)) { onPick(null); return; }
   const pick = pickPhrase(paragraph.textContent ?? '', offsetIn(paragraph, range.startContainer, range.startOffset), offsetIn(paragraph, range.endContainer, range.endOffset), paragraph.id);
   onPick(pick);
  }
  document.addEventListener('selectionchange', selectionChanged);
  return () => document.removeEventListener('selectionchange', selectionChanged);
 }, [onPick]);
 function pointerUp(event: PointerEvent<HTMLDivElement>) {
  const initial = down.current; down.current = null;
  if (!initial || Math.hypot(event.clientX - initial.x, event.clientY - initial.y) > 8 || performance.now() - initial.time > 500 || !window.getSelection()?.isCollapsed) return;
  const paragraph = paragraphAt(event.target as Node);
  if (!paragraph || !root.current?.contains(paragraph)) return;
  // WebKit uses caretRangeFromPoint; Firefox uses caretPositionFromPoint.
  const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null; caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  const caret = doc.caretRangeFromPoint?.(event.clientX, event.clientY);
  const position = !caret ? doc.caretPositionFromPoint?.(event.clientX, event.clientY) : null;
  const node = caret?.startContainer ?? position?.offsetNode; const offset = caret?.startOffset ?? position?.offset;
  if (!node || offset === undefined || paragraphAt(node) !== paragraph || node.nodeType !== Node.TEXT_NODE) return;
  const text = paragraph.textContent ?? ''; const index = offsetIn(paragraph, node, offset);
  for (const at of [index, index - 1]) {
   const pick = pickWord(text, at, paragraph.id);
   if (!pick) continue;
   // Paragraphs contain one text node. Reject whitespace taps whose nearest
   // caret happens to touch a neighbouring word.
   const hit = document.createRange(); hit.setStart(node, pick.start); hit.setEnd(node, pick.end);
   if (Array.from(hit.getClientRects()).some(r => event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom)) { onPick(pick); return; }
  }
 }
 return <div ref={root} className={`reader-text ${sans ? 'sans' : ''}`} lang="en" onPointerDown={event => { down.current = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, time: performance.now() } : null; }} onPointerCancel={() => { down.current = null; }} onPointerUp={pointerUp}>{paragraphs.map(p => <p id={p.id} data-paragraph key={p.id}>{p.text}</p>)}</div>;
}
