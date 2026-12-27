/** The numbers of the ZIP format that the writer and the reader share. See docs/adr/0017-backup-format.md. */
export const signature = {
  local: 0x04034b50, descriptor: 0x08074b50, central: 0x02014b50, end: 0x06054b50, end64: 0x06064b50, locator64: 0x07064b50,
} as const;

export const stored = 0;
export const deflated = 8;
export type Method = typeof stored | typeof deflated;

/** Values at these limits stand in the ZIP64 fields instead. */
export const max16 = 0xffff;
export const max32 = 0xffffffff;
export const zip64Extra = 0x0001;

/** Sizes and checksum follow the content, because they are only known after it was written. */
export const describedAfter = 1 << 3;
export const utf8Names = 1 << 11;

/** Writes little-endian fields one after another. */
export function fields(length: number) {
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  let at = 0;
  const next = (size: number) => { at += size; return at - size; };
  const writer = {
    u16: (value: number) => { view.setUint16(next(2), value, true); return writer; },
    u32: (value: number) => { view.setUint32(next(4), value, true); return writer; },
    u64: (value: number) => { view.setBigUint64(next(8), BigInt(value), true); return writer; },
    raw: (value: Uint8Array) => { bytes.set(value, next(value.length)); return writer; },
    bytes,
  };
  return writer;
}
