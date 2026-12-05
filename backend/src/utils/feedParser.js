// backend/src/utils/feedParser.js
// Dependency-free RSS 2.0 / Atom / JSON-feed parsing for the AI News Desk
// collector. The output is intentionally normalized to a single item shape:
//   { externalId, title, content, url, imageUrl, publishedAt }

const XML_ENTITIES = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

/** Decode the XML entities and CDATA sections commonly found in feeds. */
export function decodeXml(value) {
  if (!value) return "";
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(?:lt|gt|quot|#39|apos|nbsp);/g, (match) => XML_ENTITIES[match])
    .replace(/&#(\d{1,7});/g, (_, code) => codePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (_, code) => codePoint(parseInt(code, 16)))
    .replace(/&amp;/g, "&");
}

// fromCharCode silently truncated astral code points (emoji, some scripts);
// out-of-range or NUL references become U+FFFD instead of corrupting text.
function codePoint(code) {
  if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
  return String.fromCodePoint(code);
}

/** Only absolute http(s) URLs from a feed are kept (no javascript:, data:, file: …). */
export function safeHttpUrl(value) {
  const text = String(value ?? "").trim();
  if (!/^https?:\/\//iu.test(text) || text.length > 2000) return "";
  try {
    // Validate, but keep the original spelling: it feeds the dedupe hash.
    new URL(text);
    return text;
  } catch {
    return "";
  }
}

/** Turn feed HTML into readable plain text (paragraph breaks preserved). */
export function stripHtml(value) {
  if (!value) return "";
  return decodeXml(value)
    // Drop executable/style blocks entirely rather than keeping their code as text.
    .replace(/<(script|style|noscript|iframe|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function firstTag(block, tagNames) {
  for (const name of tagNames) {
    const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
    if (match) {
      const value = decodeXml(match[1]).trim();
      if (value) return value;
    }
  }
  return "";
}

function tagAttribute(block, tagName, attribute) {
  for (const name of tagName.split(",")) {
    const match = block.match(new RegExp(`<${name}\\b[^>]*\\b${attribute}\\s*=\\s*["']([^"']*)["']`, "i"));
    if (match && match[1]) return decodeXml(match[1]).trim();
  }
  return "";
}

function firstImageFromHtml(html) {
  const match = String(html || "").match(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
  return match ? decodeXml(match[1]).trim() : "";
}

/**
 * Collect up to `maxItems` <item>/<entry> bodies. Uses linear indexOf scanning
 * instead of a lazy backtracking regex, so a hostile or truncated feed with
 * thousands of unclosed tags cannot make parsing quadratic.
 */
function extractItems(xml, maxItems = Infinity) {
  const blocks = [];
  const lower = xml.toLowerCase();
  const opener = /<(item|entry)(?=[\s>])[^>]*>/gi;
  let match;
  while (blocks.length < maxItems && (match = opener.exec(xml)) !== null) {
    const closeTag = `</${match[1].toLowerCase()}>`;
    const start = match.index + match[0].length;
    const end = lower.indexOf(closeTag, start);
    if (end === -1) break;
    blocks.push(xml.slice(start, end));
    opener.lastIndex = end + closeTag.length;
  }
  return blocks;
}

function parseFeedItem(block) {
  const html = firstTag(block, ["content:encoded", "content", "description", "summary"]);
  const title = firstTag(block, ["title"]);
  const rssLink = firstTag(block, ["link"]);
  const atomLink = tagAttribute(block, "link", "href");
  const guid = firstTag(block, ["guid", "id"]);
  const url = safeHttpUrl(rssLink) || safeHttpUrl(atomLink) || safeHttpUrl(guid);
  const imageUrl = safeHttpUrl(tagAttribute(block, "enclosure,media:content,media:thumbnail", "url"))
    || safeHttpUrl(firstImageFromHtml(html));
  const publishedAt = firstTag(block, ["pubDate", "published", "updated", "dc:date"]);
  return {
    externalId: guid || url || title,
    title: stripHtml(title) || title,
    content: stripHtml(html),
    url,
    imageUrl,
    publishedAt: publishedAt || null,
  };
}

/** Parse an RSS 2.0 / Atom XML feed into normalized items. */
export function parseXmlFeed(xml, { maxItems = 40 } = {}) {
  if (!xml || typeof xml !== "string") return [];
  return extractItems(xml, maxItems)
    .map(parseFeedItem)
    .filter((item) => item.title || item.content);
}

function pickString(source, keys) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

/** Parse a JSON feed (`[{...}]`, `{ items: [...] }` or `{ data: [...] }`). */
export function parseJsonFeed(payload, { maxItems = 40 } = {}) {
  let list = payload;
  if (payload && !Array.isArray(payload)) {
    list = payload.items || payload.data || payload.articles || payload.results || [];
  }
  if (!Array.isArray(list)) return [];
  return list.slice(0, maxItems).map((entry) => {
    const item = entry && typeof entry === "object" ? entry : {};
    const html = pickString(item, ["content", "content_html", "description", "summary", "body", "text"]);
    const imageUrl = safeHttpUrl(pickString(item, ["image_url", "image", "imageUrl", "thumbnail", "cover_image"]))
      || safeHttpUrl(firstImageFromHtml(html));
    return {
      externalId: pickString(item, ["id", "guid", "url", "link"]),
      title: stripHtml(pickString(item, ["title", "headline", "name"])),
      content: stripHtml(html),
      url: safeHttpUrl(pickString(item, ["url", "link", "permalink"])),
      imageUrl,
      publishedAt: pickString(item, ["published_at", "publishedAt", "date_published", "date", "pubDate"]) || null,
    };
  }).filter((item) => item.title || item.content);
}

/** Parse a feed body as XML first, then fall back to JSON. */
export function parseFeed(body, options = {}) {
  if (!body) return [];
  const trimmed = body.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return parseJsonFeed(JSON.parse(trimmed), options);
    } catch {
      return [];
    }
  }
  return parseXmlFeed(body, options);
}
