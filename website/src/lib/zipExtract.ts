import { inflateRawSync } from 'node:zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;
const MAX_UNCOMPRESSED_BYTES = 5 * 1024 * 1024;

export interface ExtractedSubtitleFile {
  fileName: string;
  content: string;
}

function scoreSubtitleEntry(name: string, size: number): number {
  const lower = name.toLowerCase();
  if (!name || lower.endsWith('/') || lower.includes('__macosx')) return -1;
  if (lower.endsWith('.srt')) return 1000 + Math.min(size, 500000) / 1000;
  if (lower.endsWith('.vtt')) return 600 + Math.min(size, 500000) / 1000;
  if (lower.endsWith('.sub') || lower.endsWith('.txt')) return 200;
  return -1;
}

/**
 * Extracts the best `.srt` (or subtitle) text entry from a PKZIP archive buffer
 * using Node's built-in `zlib`, reading the ZIP Central Directory for accuracy.
 */
export function extractSrtFromZipBuffer(zipBuf: Buffer): ExtractedSubtitleFile | null {
  if (zipBuf.length < 22) return null;

  // Locate End of Central Directory (searching backwards within max comment size 65KB)
  const minOffset = Math.max(0, zipBuf.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const entryCount = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdSize = zipBuf.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  if (cdOffset + cdSize > zipBuf.length) return null;

  interface Candidate {
    name: string;
    compressionMethod: number;
    compressedSize: number;
    uncompressedSize: number;
    localHeaderOffset: number;
    score: number;
  }

  let best: Candidate | null = null;
  let cursor = cdOffset;

  for (let idx = 0; idx < entryCount && cursor + 46 <= zipBuf.length; idx++) {
    if (zipBuf.readUInt32LE(cursor) !== CD_SIGNATURE) break;

    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > zipBuf.length) break;

    const name = zipBuf.subarray(nameStart, nameEnd).toString('utf8');
    cursor = nameEnd + extraLen + commentLen;

    if (compressionMethod !== 0 && compressionMethod !== 8) continue;
    if (uncompressedSize > MAX_UNCOMPRESSED_BYTES || compressedSize > MAX_UNCOMPRESSED_BYTES) continue;

    const score = scoreSubtitleEntry(name, uncompressedSize);
    if (score >= 0 && (!best || score > best.score)) {
      best = { name, compressionMethod, compressedSize, uncompressedSize, localHeaderOffset, score };
    }
  }

  if (!best) return null;
  if (best.localHeaderOffset + 30 > zipBuf.length) return null;
  if (zipBuf.readUInt32LE(best.localHeaderOffset) !== LFH_SIGNATURE) return null;

  const lfhNameLen = zipBuf.readUInt16LE(best.localHeaderOffset + 26);
  const lfhExtraLen = zipBuf.readUInt16LE(best.localHeaderOffset + 28);
  const dataStart = best.localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
  const dataEnd = dataStart + best.compressedSize;
  if (dataEnd > zipBuf.length) return null;

  const payload = zipBuf.subarray(dataStart, dataEnd);
  const extracted =
    best.compressionMethod === 0
      ? payload
      : inflateRawSync(payload, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });

  const baseName = best.name.split('/').pop() || best.name;
  return {
    fileName: baseName,
    content: extracted.toString('utf8'),
  };
}
