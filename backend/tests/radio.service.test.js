import test from "node:test";
import assert from "node:assert/strict";
import { pickNextTrack, slotAt, localMinutes, timeToMinutes, toPublicOnAir } from "../src/services/radio.service.js";
import { detectAudioMime } from "../src/services/storage/index.js";
import { parseByteRange } from "../src/controllers/files.controller.js";

const settings = { bhajan_start: "05:00", bhajan_end: "08:00", nepali_share: 70 };
// Nepal is UTC+05:45, so 05:00 NPT = 23:15 UTC the day before.
const npt = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 11, 10, h, m) - (5 * 60 + 45) * 60 * 1000);
};
const tracks = [
  { id: "b1", kind: "bhajan" }, { id: "b2", kind: "bhajan" },
  { id: "n1", kind: "nepali" }, { id: "n2", kind: "nepali" }, { id: "n3", kind: "nepali" },
  { id: "h1", kind: "hindi" }, { id: "h2", kind: "hindi" },
];
const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };

test("clock helpers read Nepal time", () => {
  assert.equal(timeToMinutes("05:30"), 330);
  assert.equal(timeToMinutes("05:30:00"), 330);
  assert.equal(timeToMinutes("bad"), null);
  assert.equal(localMinutes(npt("07:59"), "Asia/Kathmandu"), 7 * 60 + 59);
});

test("bhajan hours are 05:00 up to (not including) 08:00 Nepal time", () => {
  assert.equal(slotAt(npt("04:59"), settings, "Asia/Kathmandu"), "mix");
  assert.equal(slotAt(npt("05:00"), settings, "Asia/Kathmandu"), "bhajan");
  assert.equal(slotAt(npt("07:59"), settings, "Asia/Kathmandu"), "bhajan");
  assert.equal(slotAt(npt("08:00"), settings, "Asia/Kathmandu"), "mix");
  assert.equal(slotAt(npt("20:00"), settings, "Asia/Kathmandu"), "mix");
});

test("a bhajan window that crosses midnight is handled", () => {
  const overnight = { bhajan_start: "22:00", bhajan_end: "02:00" };
  assert.equal(slotAt(npt("23:30"), overnight, "Asia/Kathmandu"), "bhajan");
  assert.equal(slotAt(npt("01:00"), overnight, "Asia/Kathmandu"), "bhajan");
  assert.equal(slotAt(npt("03:00"), overnight, "Asia/Kathmandu"), "mix");
  assert.equal(slotAt(npt("05:00"), { bhajan_start: "05:00", bhajan_end: "05:00" }, "Asia/Kathmandu"), "mix");
});

test("bhajan hours play only bhajans", () => {
  for (let i = 0; i < 50; i += 1) {
    assert.equal(pickNextTrack({ tracks, slot: "bhajan" }).kind, "bhajan");
  }
});

test("bhajan hours fall back to Nepali songs when no bhajans are uploaded", () => {
  const noBhajans = tracks.filter((track) => track.kind !== "bhajan");
  assert.equal(pickNextTrack({ tracks: noBhajans, slot: "bhajan" }).kind, "nepali");
});

test("the daytime mix never plays bhajans and favours Nepali by the configured share", () => {
  let nepali = 0;
  const runs = 4000;
  for (let i = 0; i < runs; i += 1) {
    const pick = pickNextTrack({ tracks, slot: "mix", nepaliShare: 70 });
    assert.notEqual(pick.kind, "bhajan");
    if (pick.kind === "nepali") nepali += 1;
  }
  const share = nepali / runs;
  assert.ok(share > 0.65 && share < 0.75, `Nepali share was ${share}`);
});

test("the share is exact at its edges: 100% Nepali and 0% Nepali", () => {
  for (let i = 0; i < 30; i += 1) {
    assert.equal(pickNextTrack({ tracks, slot: "mix", nepaliShare: 100 }).kind, "nepali");
    assert.equal(pickNextTrack({ tracks, slot: "mix", nepaliShare: 0 }).kind, "hindi");
  }
});

test("only one language uploaded: the mix plays that language", () => {
  const hindiOnly = tracks.filter((track) => track.kind === "hindi");
  assert.equal(pickNextTrack({ tracks: hindiOnly, slot: "mix", nepaliShare: 70 }).kind, "hindi");
});

test("recently played songs are skipped while others are available", () => {
  // random() = 0 picks the Nepali pool, then the first candidate.
  const pick = pickNextTrack({ tracks, slot: "mix", nepaliShare: 70, recentIds: ["n1"], random: seq(0, 0) });
  assert.equal(pick.id, "n2");
});

test("a tiny playlist still rotates instead of going silent", () => {
  const single = [{ id: "n1", kind: "nepali" }];
  assert.equal(pickNextTrack({ tracks: single, slot: "mix", recentIds: ["n1"] }).id, "n1");
});

test("an empty playlist returns nothing", () => {
  assert.equal(pickNextTrack({ tracks: [], slot: "mix" }), null);
});

test("listeners get the offset into the current song", () => {
  const now = new Date("2026-12-10T10:00:30Z");
  const onAir = toPublicOnAir({
    play_id: "p", slot: "mix", started_at: "2026-12-10T10:00:00Z", track_id: "n1",
    title: "Resham Firiri", artist: null, kind: "nepali", duration_seconds: 200, public_url: "/files/radio/x.mp3",
  }, now);
  assert.equal(onAir.offset_seconds, 30);
  assert.equal(onAir.remaining_seconds, 170);
  assert.equal(onAir.track.url, "/files/radio/x.mp3");
});

test("audio files are typed by their bytes, not their label", () => {
  const pad = (bytes) => Buffer.concat([Buffer.from(bytes), Buffer.alloc(16)]);
  assert.equal(detectAudioMime(pad([0x49, 0x44, 0x33, 0x04])), "audio/mpeg"); // ID3 tag
  assert.equal(detectAudioMime(pad([0xff, 0xfb, 0x90, 0x00])), "audio/mpeg"); // MPEG-1 Layer III frame
  assert.equal(detectAudioMime(pad([0xff, 0xf1, 0x50, 0x80])), "audio/aac"); // ADTS
  assert.equal(detectAudioMime(pad([0x4f, 0x67, 0x67, 0x53])), "audio/ogg"); // OggS
  assert.equal(detectAudioMime(pad([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70])), "audio/mp4"); // ftyp
  assert.equal(detectAudioMime(pad([0x4d, 0x5a, 0x90, 0x00])), null); // Windows .exe
  assert.equal(detectAudioMime(pad([0x3c, 0x68, 0x74, 0x6d])), null); // "<htm"
  assert.equal(detectAudioMime(Buffer.from([0xff])), null);
});

test("byte ranges are parsed safely", () => {
  assert.equal(parseByteRange(undefined, 1000), null);
  assert.deepEqual(parseByteRange("bytes=0-", 1000), { start: 0, end: 999 });
  assert.deepEqual(parseByteRange("bytes=100-199", 1000), { start: 100, end: 199 });
  assert.deepEqual(parseByteRange("bytes=900-5000", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseByteRange("bytes=-100", 1000), { start: 900, end: 999 });
  assert.equal(parseByteRange("bytes=1000-", 1000), "unsatisfiable");
  assert.equal(parseByteRange("bytes=500-100", 1000), "unsatisfiable");
  assert.equal(parseByteRange("bytes=0-10,20-30", 1000), null);
  assert.equal(parseByteRange("items=0-10", 1000), null);
  assert.equal(parseByteRange("bytes=abc", 1000), null);
});
