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
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&amp;/g, "&");
}

/** Turn feed HTML into readable plain text (paragraph breaks preserved). */
export function stripHtml(value) {
  if (!value) return "";
  return decodeXml(value)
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

function extractItems(xml) {
  const blocks = [];
  const pattern = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let match;
  while ((match = pattern.exec(xml)) !== null) {
    blocks.push(match[2]);
  }
  return blocks;
}

function parseFeedItem(block) {
  const html = firstTag(block, ["content:encoded", "content", "description", "summary"]);
  const title = firstTag(block, ["title"]);
  const rssLink = firstTag(block, ["link"]);
  const atomLink = tagAttribute(block, "link", "href");
  const guid = firstTag(block, ["guid", "id"]);
  const url = /^https?:/i.test(rssLink) ? rssLink : (/^https?:/i.test(atomLink) ? atomLink : (/^https?:/i.test(guid) ? guid : ""));
  const imageUrl = tagAttribute(block, "enclosure,media:content,media:thumbnail", "url") || firstImageFromHtml(html);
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
  return extractItems(xml)
    .slice(0, maxItems)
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
    const imageUrl = pickString(item, ["image_url", "image", "imageUrl", "thumbnail", "cover_image"])
      || firstImageFromHtml(html);
    return {
      externalId: pickString(item, ["id", "guid", "url", "link"]),
      title: stripHtml(pickString(item, ["title", "headline", "name"])),
      content: stripHtml(html),
      url: pickString(item, ["url", "link", "permalink"]),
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
