import test from "node:test";
import assert from "node:assert/strict";
import { getChannelVideos, parseFeed, resetYoutubeCache } from "../src/services/youtube.service.js";

const entry = (id, published, title = "Video") => `
 <entry>
  <yt:videoId>${id}</yt:videoId>
  <title>${title}</title>
  <published>${published}</published>
  <media:group>
   <media:description>About &amp; more #shorts</media:description>
   <media:community><media:statistics views="48"/></media:community>
  </media:group>
 </entry>`;

test("parseFeed reads videos newest first and decodes entities", () => {
  const xml = `<feed>${entry("AAAAAAAAAAA", "2020-01-01T00:00:00+00:00", "Old")}${entry("BBBBBBBBBBB", "2021-01-01T00:00:00+00:00", "Tom &amp; Jerry")}${entry("bad id", "2022-01-01T00:00:00Z")}</feed>`;
  const videos = parseFeed(xml);
  assert.equal(videos.length, 2);
  assert.equal(videos[0].id, "BBBBBBBBBBB");
  assert.equal(videos[0].title, "Tom & Jerry");
  assert.equal(videos[0].views, 48);
  assert.equal(videos[0].is_short, true);
  assert.equal(videos[0].thumbnail, "https://i.ytimg.com/vi/BBBBBBBBBBB/hqdefault.jpg");
  assert.deepEqual(parseFeed(""), []);
});

test("getChannelVideos caches and serves a stale list when YouTube fails", async () => {
  resetYoutubeCache();
  let calls = 0;
  const ok = async () => { calls += 1; return [{ id: "AAAAAAAAAAA" }]; };
  const first = await getChannelVideos({ fetcher: ok });
  await getChannelVideos({ fetcher: ok });
  assert.equal(calls, 1);
  assert.equal(first.videos.length, 1);

  const failing = async () => { throw new Error("down"); };
  const stale = await getChannelVideos({ fetcher: failing, now: Date.now() + 20 * 60 * 1000 });
  assert.equal(stale.stale, true);
  assert.equal(stale.videos[0].id, "AAAAAAAAAAA");

  resetYoutubeCache();
  await assert.rejects(getChannelVideos({ fetcher: failing }));
});
