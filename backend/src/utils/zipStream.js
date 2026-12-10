// backend/src/utils/zipStream.js
// Minimal streaming ZIP writer (stored entries, no compression): audio and
// images are already compressed, so storing is as small as deflating and far
// cheaper. Entries are written one after another straight to the output, so
// large exports never sit in memory. Classic ZIP limits apply (each entry and
// the whole archive under 4 GB, fewer than 65,535 entries); callers check the
// total first.
import { crc32 } from "node:zlib";
import { once } from "node:events";

const UTF8_NAMES_AND_DATA_DESCRIPTOR = 0x0808; // bit 11: UTF-8 names, bit 3: sizes after data

export const ZIP_MAX_BYTES = 0xffffffff;

function dosDateTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

export class ZipStreamWriter {
  constructor(output) {
    this.output = output;
    this.offset = 0;
    this.entries = [];
  }

  async write(buffer) {
    this.offset += buffer.length;
    if (!this.output.write(buffer)) await once(this.output, "drain");
  }

  /** Adds an entry from a Buffer, string or readable stream. */
  async add(name, source, date = new Date()) {
    const nameBytes = Buffer.from(name, "utf8");
    const { time, day } = dosDateTime(date);
    const headerOffset = this.offset;

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4); // version needed
    header.writeUInt16LE(UTF8_NAMES_AND_DATA_DESCRIPTOR, 6);
    header.writeUInt16LE(0, 8); // method: stored
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(day, 12);
    // crc and sizes are zero here and follow the data in a data descriptor
    header.writeUInt16LE(nameBytes.length, 26);
    await this.write(Buffer.concat([header, nameBytes]));

    let crc = 0;
    let size = 0;
    const chunks = Buffer.isBuffer(source) || typeof source === "string" ? [Buffer.from(source)] : source;
    for await (const chunk of chunks) {
      const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      crc = crc32(data, crc);
      size += data.length;
      await this.write(data);
    }
    if (size > ZIP_MAX_BYTES || this.offset > ZIP_MAX_BYTES) {
      throw new Error("Export is larger than a standard ZIP file can hold (4 GB)");
    }

    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc >>> 0, 4);
    descriptor.writeUInt32LE(size, 8);
    descriptor.writeUInt32LE(size, 12);
    await this.write(descriptor);
    this.entries.push({ nameBytes, time, day, crc: crc >>> 0, size, headerOffset });
  }

  /** Writes the central directory and ends the output. */
  async finish() {
    const start = this.offset;
    for (const entry of this.entries) {
      const record = Buffer.alloc(46);
      record.writeUInt32LE(0x02014b50, 0);
      record.writeUInt16LE(20, 4); // version made by
      record.writeUInt16LE(20, 6); // version needed
      record.writeUInt16LE(UTF8_NAMES_AND_DATA_DESCRIPTOR, 8);
      record.writeUInt16LE(0, 10);
      record.writeUInt16LE(entry.time, 12);
      record.writeUInt16LE(entry.day, 14);
      record.writeUInt32LE(entry.crc, 16);
      record.writeUInt32LE(entry.size, 20);
      record.writeUInt32LE(entry.size, 24);
      record.writeUInt16LE(entry.nameBytes.length, 28);
      record.writeUInt32LE(entry.headerOffset, 42);
      await this.write(Buffer.concat([record, entry.nameBytes]));
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(this.offset - start, 12);
    end.writeUInt32LE(start, 16);
    await this.write(end);
    this.output.end();
  }
}
