/**
 * Makes resvg's PNG smaller. In the Worker, next/og's resvg writes RGBA with the "Sub" filter on every row and a
 * quick deflate. The heatmap is opaque and mostly flat colour, so the same pixels as RGB, unfiltered and deflated
 * again, come out about a third smaller (a 21×21 grid: about 290 KB to 180 KB), for some tens of milliseconds of
 * CPU, once per finished scan (the result is cached). Uses only CompressionStream and DecompressionStream, so it
 * runs the same in the Worker and in Node.
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

interface Chunk {
  type: string;
  data: Uint8Array;
}

function readChunks(png: Uint8Array): Chunk[] | null {
  if (png.length < 8 || SIGNATURE.some((b, i) => png[i] !== b)) return null;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: Chunk[] = [];
  for (let i = 8; i + 12 <= png.length; ) {
    const n = view.getUint32(i);
    if (i + 12 + n > png.length) return null;
    out.push({ type: String.fromCharCode(...png.subarray(i + 4, i + 8)), data: png.subarray(i + 8, i + 8 + n) });
    i += 12 + n;
  }
  return out;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const body = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(body).arrayBuffer());
}

/** PNG rows back to pixels: undoes each row's filter (all five kinds), `bpp` bytes per pixel. */
export function unfilter(raw: Uint8Array, width: number, height: number, bpp: number): Uint8Array {
  const stride = width * bpp;
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const up = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[row + x - bpp] : 0;
      const b = y ? out[up + x] : 0;
      let v = raw[src + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const c = x >= bpp && y ? out[up + x - bpp] : 0;
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[row + x] = v & 255;
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) crc = CRC_TABLE[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}

/** The pixels of an 8-bit RGB or RGBA PNG, as RGBA, with its size. Null for any other kind. */
export async function decodePng(png: Uint8Array): Promise<{ width: number; height: number; rgba: Uint8Array } | null> {
  const chunks = readChunks(png);
  const head = chunks?.[0];
  if (!chunks || head?.type !== "IHDR" || head.data.length !== 13) return null;
  const view = new DataView(head.data.buffer, head.data.byteOffset, 13);
  const [width, height, depth, color, interlace] = [view.getUint32(0), view.getUint32(4), head.data[8], head.data[9], head.data[12]];
  if (depth !== 8 || (color !== 6 && color !== 2) || interlace !== 0) return null;
  const idat = chunks.filter((c) => c.type === "IDAT");
  const joined = new Uint8Array(idat.reduce((n, c) => n + c.data.length, 0));
  idat.reduce((at, c) => (joined.set(c.data, at), at + c.data.length), 0);
  const bpp = color === 6 ? 4 : 3;
  const raw = await pipe(joined, new DecompressionStream("deflate"));
  if (raw.length !== height * (width * bpp + 1)) return null;
  const px = unfilter(raw, width, height, bpp);
  if (bpp === 4) return { width, height, rgba: px };
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) rgba.set(px.subarray(i, i + 3), j);
  return { width, height, rgba };
}

/**
 * The same image as a smaller PNG: RGB without the alpha channel, unfiltered rows, one deflate. Returns the
 * input as it is when that isn't smaller, or when the image has any transparency, or isn't 8-bit RGBA.
 */
export async function compactPng(png: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  try {
    const decoded = await decodePng(png);
    if (!decoded) return png;
    const { width, height, rgba } = decoded;
    const stride = width * 3 + 1;
    const rows = new Uint8Array(height * stride);
    for (let y = 0, s = 0; y < height; y++) {
      let d = y * stride + 1;
      for (let x = 0; x < width; x++, s += 4) {
        if (rgba[s + 3] !== 255) return png;
        rows[d++] = rgba[s];
        rows[d++] = rgba[s + 1];
        rows[d++] = rgba[s + 2];
      }
    }
    const ihdr = new Uint8Array(13);
    const view = new DataView(ihdr.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    ihdr.set([8, 2, 0, 0, 0], 8);
    const parts = [new Uint8Array(SIGNATURE), chunk("IHDR", ihdr), chunk("IDAT", await pipe(rows, new CompressionStream("deflate"))), chunk("IEND", new Uint8Array(0))];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
    return out.length < png.length ? out : png;
  } catch {
    return png;
  }
}
