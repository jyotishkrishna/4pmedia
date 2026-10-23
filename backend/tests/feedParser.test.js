import test from "node:test";
import assert from "node:assert/strict";
import { parseXmlFeed, parseJsonFeed, parseFeed, stripHtml, decodeXml } from "../src/utils/feedParser.js";

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>4P Test Feed</title>
    <item>
      <title><![CDATA[सरकारले नयाँ बजेट सार्वजनिक गर्‍यो]]></title>
      <link>https://example.com/news/1</link>
      <guid>https://example.com/news/1</guid>
      <description><![CDATA[<p>अर्थ मन्त्रालयले &amp; आज बजेट प्रस्तुत गरेको छ।</p>]]></description>
      <pubDate>Mon, 06 Oct 2026 08:00:00 GMT</pubDate>
      <media:content url="https://example.com/photo.jpg" />
    </item>
    <item>
      <title>Second story</title>
      <link>https://example.com/news/2</link>
    </item>
  </channel>
</rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Atom headline</title>
    <link href="https://example.com/atom/1" rel="alternate" />
    <id>tag:example.com,2026:1</id>
    <summary>Short summary text</summary>
    <updated>2026-10-06T08:00:00Z</updated>
  </entry>
</feed>`;

test("RSS items are normalized with cleaned text and image extraction", () => {
  const items = parseXmlFeed(RSS);
  assert.equal(items.length, 2);
  assert.match(items[0].title, /सरकारले नयाँ बजेट सार्वजनिक/);
  assert.equal(items[0].url, "https://example.com/news/1");
  assert.equal(items[0].imageUrl, "https://example.com/photo.jpg");
  assert.match(items[0].content, /अर्थ मन्त्रालयले & आज बजेट/);
  assert.equal(items[1].title, "Second story");
});

test("Atom entries fall back to the link href when there is no text link", () => {
  const items = parseXmlFeed(ATOM);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Atom headline");
  assert.equal(items[0].url, "https://example.com/atom/1");
  assert.equal(items[0].publishedAt, "2026-10-06T08:00:00Z");
});

test("JSON feeds accept several common container shapes", () => {
  const items = parseJsonFeed({ items: [{ title: "JSON one", url: "https://example.com/j1", content_html: "<p>Body</p>" }] });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "JSON one");
  assert.equal(items[0].content, "Body");
  const direct = parseJsonFeed([{ headline: "Direct", link: "https://example.com/d" }]);
  assert.equal(direct[0].title, "Direct");
  assert.equal(direct[0].url, "https://example.com/d");
});

test("parseFeed auto-detects XML versus JSON bodies", () => {
  assert.equal(parseFeed(RSS).length, 2);
  assert.equal(parseFeed(JSON.stringify([{ title: "Only", content: "Body text" }])).length, 1);
  assert.deepEqual(parseFeed("not a feed"), []);
});

test("HTML/entity helpers produce clean plain text", () => {
  assert.equal(decodeXml("&lt;b&gt;x&lt;/b&gt; &amp; y"), "<b>x</b> & y");
  assert.equal(stripHtml("<p>Hello<br>world &amp; team</p>"), "Hello\nworld & team");
});
