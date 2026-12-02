import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../public/covers');

const SONG_QUERIES = [
  { id: 'currents', query: 'The Less I Know the Better Tame Impala', artist: 'tame impala', album: 'currents' },
  { id: 'igor', query: 'EARFQUAKE Tyler The Creator', artist: 'tyler', album: 'igor' },
  { id: 'dsotm', query: 'The Great Gig in the Sky Pink Floyd', artist: 'pink floyd', album: 'dark side' },
];

for (const item of SONG_QUERIES) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(item.query)}&entity=song&country=us&limit=15`;
  const res = await fetch(url);
  const data = await res.json();
  const match =
    (data.results || []).find(
      (r) =>
        r.artistName?.toLowerCase().includes(item.artist) &&
        r.collectionName?.toLowerCase().includes(item.album) &&
        !r.collectionName?.toLowerCase().includes('live') &&
        !r.collectionName?.toLowerCase().includes('b-sides')
    ) || data.results?.[0];

  if (!match || !match.artworkUrl100) {
    throw new Error(`Not found via song search: ${item.id}`);
  }
  const hiResUrl = match.artworkUrl100.replace('100x100bb', '1200x1200bb');
  const imgRes = await fetch(hiResUrl);
  if (!imgRes.ok) throw new Error(`Download failed for ${item.id}: ${imgRes.status}`);
  const buf = Buffer.from(await imgRes.arrayBuffer());
  await fs.writeFile(path.join(outDir, `${item.id}.jpg`), buf);
  console.log(`Fixed ${item.id}.jpg (${(buf.length / 1024).toFixed(0)} KB) — ${match.artistName} — ${match.collectionName}`);
}
