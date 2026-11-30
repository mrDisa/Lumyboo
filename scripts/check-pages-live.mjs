import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Build first: compare the deployment to the reviewed local publication.
const base = new URL(process.argv[2] ?? 'https://mrdisa.github.io/Lumyboo/');
if (base.protocol !== 'https:' || !base.pathname.endsWith('/')) {
 throw Error('Expected an HTTPS deployment URL ending in /');
}
const dist = new URL('../apps/web/dist-pages/', import.meta.url);
const local = JSON.parse(await readFile(new URL('publication.json', dist), 'utf8'));
async function get(relative) {
 const url = new URL(relative, base);
 if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) {
  throw Error(`Resource outside deployment: ${relative}`);
 }
 const response = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000) });
 if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
 return Buffer.from(await response.arrayBuffer());
}
const live = JSON.parse((await get('publication.json')).toString('utf8'));
if (JSON.stringify(live) !== JSON.stringify(local)) throw Error('Published catalog differs from local build');
const manifest = JSON.parse((await get('manifest.webmanifest')).toString('utf8'));
if (manifest.scope !== base.pathname || manifest.start_url !== `${base.pathname}#/app`) {
 throw Error('Published PWA scope or start URL differs from deployment');
}
// Bound concurrency and report every failed text without stopping the other checks.
const pending = [...live.books];
const failures = [];
await Promise.all(Array.from({ length: Math.min(4, pending.length) }, async () => {
 while (pending.length) {
  const book = pending.shift();
  try {
   const raw = await get(book.url.replace(/^\//, ''));
   if (raw.length !== book.bytes || createHash('sha256').update(raw).digest('hex') !== book.sha256) {
    throw Error('Published text size or SHA-256 differs');
   }
  } catch (error) {
   failures.push(`${book.id}: ${error.message}`);
  }
 }
}));
if (failures.length) throw Error(failures.join('\n'));
console.log(`Verified HTTPS publication: ${live.books.length} texts match the reviewed build; PWA scope matches.`);
