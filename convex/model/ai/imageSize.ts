/**
 * Read pixel dimensions straight from an image file's header bytes — no
 * dependencies, works on a partial download (only the front of the file).
 * Covers PNG, GIF, WebP (VP8 / VP8L / VP8X) and JPEG. Returns undefined for
 * anything unrecognized or truncated.
 */

export type ImageSize = { width: number; height: number };

function hasPrefix(buf: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > buf.length) {
    return false;
  }
  for (let i = 0; i < text.length; i++) {
    if (buf[offset + i] !== text.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

function readU16be(buf: Uint8Array, offset: number): number {
  return ((buf[offset] ?? 0) << 8) | (buf[offset + 1] ?? 0);
}

function readU16le(buf: Uint8Array, offset: number): number {
  return (buf[offset] ?? 0) | ((buf[offset + 1] ?? 0) << 8);
}

function readU24le(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] ?? 0) |
    ((buf[offset + 1] ?? 0) << 8) |
    ((buf[offset + 2] ?? 0) << 16)
  );
}

function readU32be(buf: Uint8Array, offset: number): number {
  return (
    (((buf[offset] ?? 0) << 24) |
      ((buf[offset + 1] ?? 0) << 16) |
      ((buf[offset + 2] ?? 0) << 8) |
      (buf[offset + 3] ?? 0)) >>>
    0
  );
}

/** PNG: 8-byte signature, then the IHDR chunk holds width/height at 16/20. */
function readPng(buf: Uint8Array): ImageSize | undefined {
  if (buf.length < 24 || buf[0] !== 0x89 || !hasPrefix(buf, 1, "PNG")) {
    return undefined;
  }
  return { width: readU32be(buf, 16), height: readU32be(buf, 20) };
}

/** GIF: logical screen descriptor right after the 6-byte version block. */
function readGif(buf: Uint8Array): ImageSize | undefined {
  if (buf.length < 10 || !hasPrefix(buf, 0, "GIF")) {
    return undefined;
  }
  return { width: readU16le(buf, 6), height: readU16le(buf, 8) };
}

/** WebP: a RIFF container tagged WEBP; dimensions depend on the sub-format. */
function readWebp(buf: Uint8Array): ImageSize | undefined {
  if (buf.length < 30 || !hasPrefix(buf, 0, "RIFF") || !hasPrefix(buf, 8, "WEBP")) {
    return undefined;
  }
  if (hasPrefix(buf, 12, "VP8 ")) {
    // Lossy: 14-bit width/height after the frame tag + start code.
    return {
      width: readU16le(buf, 26) & 0x3fff,
      height: readU16le(buf, 28) & 0x3fff,
    };
  }
  if (hasPrefix(buf, 12, "VP8L")) {
    // Lossless: 14-bit width-1 then height-1, bit-packed from byte 21.
    const b0 = buf[21] ?? 0;
    const b1 = buf[22] ?? 0;
    const b2 = buf[23] ?? 0;
    const b3 = buf[24] ?? 0;
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | (b1 >> 6)),
    };
  }
  if (hasPrefix(buf, 12, "VP8X")) {
    // Extended: 24-bit canvas width-1 / height-1 at 24 and 27.
    return {
      width: 1 + readU24le(buf, 24),
      height: 1 + readU24le(buf, 27),
    };
  }
  return undefined;
}

/** JPEG markers that begin a frame header (SOF0-15 minus DHT/JPG/DAC). */
function isStartOfFrame(marker: number): boolean {
  return (
    marker >= 0xc0 &&
    marker <= 0xcf &&
    marker !== 0xc4 &&
    marker !== 0xc8 &&
    marker !== 0xcc
  );
}

/** JPEG: walk the segment chain until a start-of-frame carries the size. */
function readJpeg(buf: Uint8Array): ImageSize | undefined {
  if (buf.length < 2 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return undefined;
  }
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buf[offset + 1] ?? 0;
    if (isStartOfFrame(marker)) {
      // Segment layout: FF, marker, length(2), precision(1), height(2), width(2).
      return {
        width: readU16be(buf, offset + 7),
        height: readU16be(buf, offset + 5),
      };
    }
    const segmentLength = readU16be(buf, offset + 2);
    if (segmentLength <= 0) {
      break;
    }
    offset += 2 + segmentLength;
  }
  return undefined;
}

export function readImageSize(buf: Uint8Array): ImageSize | undefined {
  return readPng(buf) ?? readGif(buf) ?? readWebp(buf) ?? readJpeg(buf);
}
