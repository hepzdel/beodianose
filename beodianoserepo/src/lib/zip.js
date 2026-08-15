// zip.js
// A minimal ZIP reader and writer with no external dependencies. Reading uses the
// browser's native DecompressionStream for deflated entries; writing stores
// entries uncompressed (method 0), which keeps the writer tiny and still produces
// a fully valid .docx. Used by extract.js and export.js.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function inflateRaw(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

// Locate the End Of Central Directory record and return its fields.
function findEOCD(view, bytes) {
  const maxBack = Math.min(bytes.length, 65557);
  for (let i = bytes.length - 22; i >= bytes.length - maxBack; i--) {
    if (i < 0) break;
    if (view.getUint32(i, true) === 0x06054b50) {
      return {
        entries: view.getUint16(i + 10, true),
        cdOffset: view.getUint32(i + 16, true),
      };
    }
  }
  throw new Error("Not a valid ZIP archive (no end-of-central-directory record).");
}

// Read one named entry from a ZIP archive given as an ArrayBuffer or Uint8Array.
export async function unzipFile(buffer, targetName) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { entries, cdOffset } = findEOCD(view, bytes);
  const decoder = new TextDecoder();

  let ptr = cdOffset;
  for (let i = 0; i < entries; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));

    if (name === targetName) {
      // Jump to the local header to find where the data actually starts.
      if (view.getUint32(localOffset, true) !== 0x04034b50) {
        throw new Error("Corrupt local header for " + targetName);
      }
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const raw = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) return new Uint8Array(raw);
      if (method === 8) return await inflateRaw(raw);
      throw new Error("Unsupported ZIP compression method " + method);
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

export async function unzipText(buffer, targetName) {
  const bytes = await unzipFile(buffer, targetName);
  if (!bytes) return null;
  return new TextDecoder().decode(bytes);
}

// Build a ZIP from a list of { name, data } entries, where data is a string or a
// Uint8Array. Returns a Uint8Array. All entries are stored uncompressed.
export function zipStore(entries) {
  const enc = new TextEncoder();
  const files = entries.map((e) => ({
    nameBytes: enc.encode(e.name),
    data: typeof e.data === "string" ? enc.encode(e.data) : e.data,
  }));

  const localParts = [];
  const central = [];
  let offset = 0;

  for (const f of files) {
    const crc = crc32(f.data);
    const size = f.data.length;

    const local = new Uint8Array(30 + f.nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);        // version needed
    lv.setUint16(6, 0, true);         // flags
    lv.setUint16(8, 0, true);         // method: store
    lv.setUint16(10, 0, true);        // mod time
    lv.setUint16(12, 0x21, true);     // mod date (1980-01-01)
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);     // compressed size
    lv.setUint32(22, size, true);     // uncompressed size
    lv.setUint16(26, f.nameBytes.length, true);
    lv.setUint16(28, 0, true);        // extra length
    local.set(f.nameBytes, 30);

    localParts.push(local, f.data);

    const cd = new Uint8Array(46 + f.nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, f.nameBytes.length, true);
    cv.setUint16(30, 0, true);        // extra
    cv.setUint16(32, 0, true);        // comment
    cv.setUint16(34, 0, true);        // disk
    cv.setUint16(36, 0, true);        // internal attrs
    cv.setUint32(38, 0, true);        // external attrs
    cv.setUint32(42, offset, true);   // local header offset
    cd.set(f.nameBytes, 46);
    central.push(cd);

    offset += local.length + f.data.length;
  }

  const cdStart = offset;
  let cdSize = 0;
  for (const c of central) cdSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);
  ev.setUint16(20, 0, true);

  const all = [...localParts, ...central, eocd];
  let total = 0;
  for (const p of all) total += p.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of all) { out.set(p, pos); pos += p.length; }
  return out;
}
