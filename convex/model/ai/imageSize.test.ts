import { describe, expect, test } from "vitest";
import { readImageSize } from "./imageSize";

// Fixtures are hand-assembled from the published format specs (PNG IHDR,
// GIF logical screen descriptor, WebP RIFF chunks, JPEG SOF segments) — an
// independent source of truth for the parser under test.

function bytes(...parts: (number[] | Uint8Array | string)[]): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === "string") {
      for (const ch of part) {
        out.push(ch.charCodeAt(0));
      }
    } else {
      out.push(...part);
    }
  }
  return new Uint8Array(out);
}

function be32(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function le16(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff];
}

describe("readImageSize", () => {
  test("PNG: IHDR width/height (big-endian at 16/20)", () => {
    const png = bytes(
      [0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a],
      be32(13), "IHDR",
      be32(640), be32(480),
      [8, 6, 0, 0, 0],
    );
    expect(readImageSize(png)).toEqual({ width: 640, height: 480 });
  });

  test("PNG: truncated header returns undefined", () => {
    const truncated = bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a], be32(13));
    expect(readImageSize(truncated)).toBeUndefined();
  });

  test("GIF: logical screen size (little-endian at 6/8)", () => {
    const gif = bytes("GIF89a", le16(320), le16(200), [0x00, 0x00, 0x00]);
    expect(readImageSize(gif)).toEqual({ width: 320, height: 200 });
  });

  test("WebP VP8 (lossy): 14-bit dimensions at 26/28", () => {
    const vp8 = bytes(
      "RIFF", be32(0).reverse(), "WEBP",
      "VP8 ", [0x14, 0x00, 0x00, 0x00],
      // frame tag (3) + start code 9d 01 2a
      [0x30, 0x01, 0x00], [0x9d, 0x01, 0x2a],
      le16(320), le16(240),
    );
    expect(readImageSize(vp8)).toEqual({ width: 320, height: 240 });
  });

  test("WebP VP8L (lossless): bit-packed dimensions", () => {
    // width 100, height 50 → width-1=99 (0x63); height-1=49:
    // b1 carries height bits 0-1 in its top two bits (01 → 0x40),
    // b2 carries bits 2-9 (49 >> 2 = 12), b3 bits 10-13 (0).
    const vp8l = bytes(
      "RIFF", [0, 0, 0, 0], "WEBP",
      "VP8L", [0x10, 0x00, 0x00, 0x00],
      [0x2f],
      [0x63, 0x40, 0x0c, 0x00],
      [0x00, 0x00, 0x00, 0x00, 0x00],
    );
    expect(readImageSize(vp8l)).toEqual({ width: 100, height: 50 });
  });

  test("WebP VP8X (extended): 24-bit dimensions minus one", () => {
    const vp8x = bytes(
      "RIFF", [0, 0, 0, 0], "WEBP",
      "VP8X", [0x0a, 0x00, 0x00, 0x00],
      [0x00], [0x00, 0x00, 0x00],
      // canvas width-1 = 199, height-1 = 99 (little-endian 24-bit)
      [0xc7, 0x00, 0x00], [0x63, 0x00, 0x00],
    );
    expect(readImageSize(vp8x)).toEqual({ width: 200, height: 100 });
  });

  test("JPEG: walks segments to SOF0 and reads height then width", () => {
    const jpeg = bytes(
      [0xff, 0xd8],
      // APP0 "JFIF" segment: length 16 (2 len bytes + 14 payload)
      [0xff, 0xe0, 0x00, 0x10], "JFIF", [0x00, 0x01, 0x02, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00],
      // SOF0: length 17, precision 8, height 480, width 640
      [0xff, 0xc0, 0x00, 0x11, 0x08], [0x01, 0xe0], [0x02, 0x80],
      [0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01],
    );
    expect(readImageSize(jpeg)).toEqual({ width: 640, height: 480 });
  });

  test("JPEG: progressive SOF2 marker is also a frame header", () => {
    const jpeg = bytes(
      [0xff, 0xd8],
      [0xff, 0xc2, 0x00, 0x11, 0x08], [0x00, 0x64], [0x00, 0xc8],
      [0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01],
    );
    expect(readImageSize(jpeg)).toEqual({ width: 200, height: 100 });
  });

  test("JPEG: a huffman-table marker (not SOF) is skipped, zero-length segment aborts", () => {
    const noFrame = bytes(
      [0xff, 0xd8],
      // DHT segment with a bogus zero length must not loop forever
      [0xff, 0xc4, 0x00, 0x00],
      [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
    );
    expect(readImageSize(noFrame)).toBeUndefined();
  });

  test("WebP with an unknown chunk fourCC returns undefined", () => {
    const odd = bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8Z", new Uint8Array(20));
    expect(readImageSize(odd)).toBeUndefined();
  });

  test("WebP container shorter than 30 bytes returns undefined", () => {
    const short = bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8 ");
    expect(readImageSize(short)).toBeUndefined();
  });

  test("GIF shorter than its descriptor returns undefined", () => {
    expect(readImageSize(bytes("GIF89a", [0x40]))).toBeUndefined();
  });

  test("JPEG: DAC (0xCC) and JPG (0xC8) markers are not frame headers", () => {
    const jpeg = bytes(
      [0xff, 0xd8],
      [0xff, 0xcc, 0x00, 0x04, 0x00, 0x00],
      [0xff, 0xc8, 0x00, 0x04, 0x00, 0x00],
      [0xff, 0xc0, 0x00, 0x11, 0x08], [0x00, 0x10], [0x00, 0x20],
      [0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01],
    );
    expect(readImageSize(jpeg)).toEqual({ width: 32, height: 16 });
  });

  test.each([0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])(
    "JPEG frame marker 0x%s carries dimensions",
    (marker) => {
      const jpeg = bytes(
        [0xff, 0xd8],
        [0xff, marker, 0x00, 0x11, 0x08], [0x00, 0x0a], [0x00, 0x14],
        [0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01],
      );
      expect(readImageSize(jpeg)).toEqual({ width: 20, height: 10 });
    },
  );

  test("PNG magic must match every signature byte", () => {
    const almost = bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a]);
    const wrongFirst = new Uint8Array(24);
    wrongFirst.set(almost);
    wrongFirst[0] = 0x88;
    expect(readImageSize(wrongFirst)).toBeUndefined();
  });

  test("RIFF container without the WEBP tag is not WebP", () => {
    const wav = bytes("RIFF", [0, 0, 0, 0], "WAVE", "fmt ", new Uint8Array(20));
    expect(readImageSize(wav)).toBeUndefined();
  });

  test("VP8 dimensions mask to 14 bits", () => {
    const vp8 = bytes(
      "RIFF", [0, 0, 0, 0], "WEBP", "VP8 ", [0x14, 0x00, 0x00, 0x00],
      [0x30, 0x01, 0x00], [0x9d, 0x01, 0x2a],
      // Raw LE values with scaling bits set in the top 2 bits.
      [0x40, 0x81], le16(0xc0f0),
    );
    expect(readImageSize(vp8)).toEqual({ width: 0x0140, height: 0x00f0 });
  });

  test("unknown or empty buffers return undefined", () => {
    expect(readImageSize(new Uint8Array(0))).toBeUndefined();
    expect(readImageSize(bytes("this is not an image at all....."))).toBeUndefined();
    // BMP magic — recognized by nothing here
    expect(readImageSize(bytes("BM", [0, 0, 0, 0, 0, 0, 0, 0]))).toBeUndefined();
  });
});
