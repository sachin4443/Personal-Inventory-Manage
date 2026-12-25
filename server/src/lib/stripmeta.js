'use strict';
/* Removes hidden metadata (GPS position, camera EXIF, XMP, Photoshop/IPTC blocks, text comments) from uploaded
   photos WITHOUT re-encoding: the compressed image data is copied unchanged, so a coin or note keeps every detail.
   JPEG: the EXIF orientation is kept (as a tiny new EXIF block) so phone photos are not shown sideways; the colour
   profile (ICC, APP2) and Adobe colour block (APP14) are kept. PNG and WebP: text / EXIF / XMP chunks are dropped.
   Anything it cannot read is returned as it came (the upload was already checked to be a real image). */

function jpegOrientation(app1) {
  // app1 = segment data after the length: "Exif\0\0" + TIFF
  if (app1.length < 14 || app1.toString('latin1', 0, 6) !== 'Exif\0\0') return 1;
  const t = app1.subarray(6);
  const le = t.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  try {
    const ifd = u32(4);
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
    }
  } catch (e) { /* broken EXIF */ }
  return 1;
}

function orientationSegment(o) {
  const b = Buffer.alloc(36);
  b.writeUInt16BE(0xFFE1, 0); b.writeUInt16BE(34, 2);
  b.write('Exif\0\0', 4, 'latin1'); b.write('MM', 10, 'latin1'); b.writeUInt16BE(42, 12); b.writeUInt32BE(8, 14);
  b.writeUInt16BE(1, 18); // one entry
  b.writeUInt16BE(0x0112, 20); b.writeUInt16BE(3, 22); b.writeUInt32BE(1, 24); b.writeUInt16BE(o, 28); // Orientation SHORT
  b.writeUInt32BE(0, 32); // no next IFD
  return b;
}

function stripJpeg(buf) {
  const out = [buf.subarray(0, 2)];
  let i = 2; let orientation = 1; let changed = false;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xFF) return buf; // not a segment: leave the file alone
    const marker = buf[i + 1];
    if (marker === 0xD8 || (marker >= 0xD0 && marker <= 0xD7) || marker === 0x01) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    if (marker === 0xFF) { i += 1; continue; } // fill byte
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return buf;
    if (marker === 0xDA) { out.push(buf.subarray(i)); break; } // start of scan: the rest is image data, copied as is
    const data = buf.subarray(i + 4, i + 2 + len);
    const exif = marker === 0xE1 && data.toString('latin1', 0, 6) === 'Exif\0\0';
    const xmp = marker === 0xE1 && !exif;
    const drop = exif || xmp || marker === 0xED /* Photoshop / IPTC */ || marker === 0xFE /* comment */
      || (marker >= 0xE3 && marker <= 0xEF && marker !== 0xEE); // other app blocks (maker notes, FlashPix…); APP14 Adobe kept
    if (exif) orientation = jpegOrientation(data);
    if (drop) changed = true; else out.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  if (!changed) return buf;
  if (orientation !== 1) out.splice(1, 0, orientationSegment(orientation));
  return Buffer.concat(out);
}

function stripPng(buf) {
  const out = [buf.subarray(0, 8)];
  let i = 8; let changed = false;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    if (i + 12 + len > buf.length) return buf;
    if (['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'].includes(type)) changed = true;
    else out.push(buf.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === 'IEND') break;
  }
  return changed ? Buffer.concat(out) : buf;
}

function stripWebp(buf) {
  if (buf.length < 20 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') return buf;
  const chunks = []; let i = 12; let changed = false;
  while (i + 8 <= buf.length) {
    const type = buf.toString('latin1', i, i + 4);
    const size = buf.readUInt32LE(i + 4);
    const end = i + 8 + size + (size & 1);
    if (i + 8 + size > buf.length) return buf;
    if (type === 'EXIF' || type === 'XMP ') changed = true;
    else chunks.push(Buffer.from(buf.subarray(i, Math.min(end, buf.length))));
    i = end;
  }
  if (!changed) return buf;
  const vp8x = chunks.find((c) => c.toString('latin1', 0, 4) === 'VP8X');
  if (vp8x) vp8x[8] &= ~(0x08 | 0x04); // flags: no EXIF, no XMP
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(body.length + 4, 4); head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

/** mime: image/jpeg | image/png | image/webp (others come back unchanged). */
function strip(buf, mime) {
  try {
    if (mime === 'image/jpeg') return stripJpeg(buf);
    if (mime === 'image/png') return stripPng(buf);
    if (mime === 'image/webp') return stripWebp(buf);
  } catch (e) { /* unreadable: keep as is */ }
  return buf;
}

module.exports = { strip, jpegOrientation };
