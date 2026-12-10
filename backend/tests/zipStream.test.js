import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough, Readable } from "node:stream";
import { crc32 } from "node:zlib";
import { ZipStreamWriter } from "../src/utils/zipStream.js";

async function buildZip(entries) {
  const out = new PassThrough();
  const chunks = [];
  out.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise((resolve) => out.on("end", resolve));
  const zip = new ZipStreamWriter(out);
  for (const [name, source] of entries) await zip.add(name, source, new Date(2026, 11, 10, 9, 30, 0));
  await zip.finish();
  await done;
  return Buffer.concat(chunks);
}

/** Reads a stored-entry ZIP through its central directory, as unzip tools do. */
function readZip(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, "end-of-central-directory record present");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const files = [];
  for (let i = 0; i < count; i += 1) {
    assert.equal(zip.readUInt32LE(at), 0x02014b50);
    const flags = zip.readUInt16LE(at + 8);
    const crc = zip.readUInt32LE(at + 16);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const offset = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    assert.equal(zip.readUInt32LE(offset), 0x04034b50, `${name}: local header where the directory says`);
    const localNameLength = zip.readUInt16LE(offset + 26);
    const data = zip.subarray(offset + 30 + localNameLength, offset + 30 + localNameLength + size);
    files.push({ name, flags, crc, data });
    at += 46 + nameLength;
  }
  return files;
}

test("ZIP export stores every entry intact, with UTF-8 names and correct checksums", async () => {
  const song = Buffer.alloc(200_000, 7);
  const zip = await buildZip([
    ["Nepali songs/001 बाँसुरीको धुन.ogg", Readable.from([song.subarray(0, 70_000), song.subarray(70_000)])],
    ["Bhajans/001 Ganpati Vandana.ogg", Buffer.from("OggS fake audio")],
    ["playlist.csv", "﻿\"Title\"\r\n\"Kati Mitha\"\r\n"],
  ]);
  const files = readZip(zip);
  assert.deepEqual(files.map((f) => f.name), ["Nepali songs/001 बाँसुरीको धुन.ogg", "Bhajans/001 Ganpati Vandana.ogg", "playlist.csv"]);
  assert.ok(files[0].data.equals(song), "streamed song bytes are intact");
  assert.equal(files[1].data.toString(), "OggS fake audio");
  for (const file of files) {
    assert.equal(file.crc, crc32(file.data) >>> 0, `${file.name}: checksum matches`);
    assert.ok(file.flags & 0x0800, `${file.name}: flagged as a UTF-8 name`);
  }
});

test("an empty export is still a valid ZIP", async () => {
  const zip = await buildZip([]);
  assert.equal(zip.length, 22);
  assert.equal(readZip(zip).length, 0);
});
