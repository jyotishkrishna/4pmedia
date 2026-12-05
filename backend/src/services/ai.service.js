// backend/src/services/ai.service.js
// Provider-agnostic AI analysis for the AI News Desk. A single call turns a raw
// collected item into an editorial draft: Nepali headline, summary, rewritten
// body, category, tags and SEO fields.
//
// Providers:
//   openai — any OpenAI-compatible /chat/completions endpoint (OpenAI,
//            OpenRouter, Groq, Together, a local vLLM gateway, …)
//   ollama — local Ollama's OpenAI-compatible endpoint
//   gemini — Google Generative Language API
//   none   — deterministic offline analyzer (no external calls)
//
// A provider error never breaks the pipeline: analysis degrades to the offline
// analyzer and records the reason in `notes`.

import { env } from "../config/env.js";

export const AI_CATEGORIES = [
  "राजनीति",
  "अर्थतन्त्र",
  "व्यवसाय",
  "समाज",
  "प्रविधि",
  "शिक्षा",
  "स्वास्थ्य",
  "खेलकुद",
  "मनोरञ्जन",
  "विश्व",
];

const CATEGORY_KEYWORDS = {
  राजनीति: ["राजनीति", "सरकार", "मन्त्री", "प्रधानमन्त्री", "संसद", "निर्वाचन", "पार्टी", "politic", "election", "minister", "parliament", "government"],
  अर्थतन्त्र: ["अर्थ", "अर्थतन्त्र", "बजेट", "बैंक", "मुद्रा", "कर", "मूल्यवृद्धि", "राष्ट्र बैंक", "economy", "budget", "bank", "inflation", "tax", "finance"],
  व्यवसाय: ["व्यवसाय", "व्यापार", "कम्पनी", "लगानी", "उद्योग", "निर्यात", "आयात", "बजार", "business", "company", "trade", "industry", "market", "invest"],
  प्रविधि: ["प्रविधि", "टेक्नोलोजी", "मोबाइल", "इन्टरनेट", "सफ्टवेयर", "एआई", "कम्प्युटर", "technology", "software", "internet", "mobile", "ai", "tech"],
  शिक्षा: ["शिक्षा", "विद्यालय", "विश्वविद्यालय", "परीक्षा", "विद्यार्थी", "education", "school", "university", "exam", "student"],
  स्वास्थ्य: ["स्वास्थ्य", "अस्पताल", "रोग", "उपचार", "खोप", "चिकित्सक", "health", "hospital", "disease", "vaccine", "doctor", "medicine"],
  खेलकुद: ["खेल", "क्रिकेट", "फुटबल", "खेलकुद", "प्रतियोगिता", "sport", "cricket", "football", "match", "tournament", "olympic"],
  मनोरञ्जन: ["मनोरञ्जन", "फिल्म", "चलचित्र", "कलाकार", "गीत", "संगीत", "entertainment", "movie", "music", "actor", "film", "celebrity"],
  विश्व: ["विश्व", "अन्तर्राष्ट्रिय", "अमेरिका", "चीन", "भारत", "युरोप", "world", "international", "global", "america", "china", "europe"],
};

const NEPALI_STOPWORDS = new Set([
  "र", "पनि", "को", "मा", "लाई", "ले", "बाट", "छ", "छन्", "हो", "भएको", "गरेको", "यो", "त्यो",
  "तर", "कि", "भने", "गर्न", "गरी", "सक्ने", "अनि", "एक", "दुई", "हुन्", "हुने", "गरे",
]);

export function isAiConfigured() {
  return env.ai.isConfigured;
}

export function getAiStatus() {
  return {
    provider: env.ai.provider,
    model: env.ai.model || null,
    configured: env.ai.isConfigured,
  };
}

function cleanText(value, max = 20000) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function guessCategory(text) {
  const haystack = String(text || "").toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    const score = keywords.reduce((sum, keyword) => (haystack.includes(keyword.toLowerCase()) ? sum + 1 : sum), 0);
    if (score > bestScore) {
      bestScore = score;
      best = category;
    }
  }
  return best;
}

function extractTags(text, limit = 6) {
  const words = String(text || "")
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 3 && !NEPALI_STOPWORDS.has(word));
  const counts = new Map();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word]) => word);
}

function splitSentences(text) {
  return String(text || "").split(/(?<=[।.!?])\s+/).map((part) => part.trim()).filter(Boolean);
}

function firstParagraphs(text, maxParagraphs = 5) {
  return String(text || "")
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, maxParagraphs)
    .join("\n\n");
}

/** Deterministic analysis used when no provider is configured or a call fails. */
export function offlineAnalyze({ title, content, categoryHint }) {
  const body = cleanText(content, 12000);
  const sentences = splitSentences(body);
  const summarySource = sentences.slice(0, 2).join(" ") || body.slice(0, 280);
  const headline = cleanText(title, 300) || sentences[0]?.slice(0, 120) || "समाचार";
  const category = categoryHint || guessCategory(`${title} ${body}`) || "समाज";
  const tags = extractTags(`${title} ${body}`);
  return {
    title: headline,
    summary: summarySource.slice(0, 320),
    body: firstParagraphs(body, 6) || body,
    category,
    tags,
    language: "ne",
    seoTitle: cleanText(headline, 300),
    seoDescription: summarySource.slice(0, 1000),
    confidence: 0.35,
    provider: "offline",
    model: null,
    notes: "AI provider छैन — offline analyzer ले तयार गरेको draft।",
  };
}

function buildPrompt({ title, content, sourceName, sourceUrl, categoryHint }) {
  const system = [
    "तपाईं 4P Media & Research Center का व्यावसायिक नेपाली समाचार सम्पादक हुनुहुन्छ।",
    "दिइएको स्रोत सामग्रीलाई तथ्यपरक, तटस्थ र स्पष्ट नेपालीमा पुनर्लेखन गर्नुहोस्।",
    "कुनै तथ्य नबनाउनुहोस्, अतिरञ्जना नगर्नुहोस् र स्रोतलाई क्रेडिट दिनुहोस्।",
    "कडा JSON मात्र फर्काउनुहोस् — कुनै व्याख्या वा code block नराख्नुहोस्।",
    `category फिल्ड निम्नमध्ये एक हुनुपर्छ: ${AI_CATEGORIES.join(", ")}।`,
  ].join("\n");
  const schema = JSON.stringify({
    title: "नेपाली समाचार शीर्षक",
    summary: "२-३ वाक्यको नेपाली सारांश (अधिकतम ३२० अक्षर)",
    body: "नेपालीमा पुनर्लेखित समाचार, ३-६ छोटा अनुच्छेद",
    category: "माथिको सूचीबाट एक",
    tags: ["३-६ नेपाली मुख्य शब्द"],
    language: "ne",
    seo_title: "SEO शीर्षक",
    seo_description: "SEO विवरण",
    confidence: 0.0,
    notes: "स्रोत/attribution सम्बन्धी छोटो टिप्पणी",
  }, null, 2);
  const user = [
    `स्रोत: ${sourceName || "अज्ञात"}${sourceUrl ? ` (${sourceUrl})` : ""}`,
    categoryHint ? `सुझावित category: ${categoryHint}` : "",
    `मूल शीर्षक: ${cleanText(title, 300) || "(छैन)"}`,
    "मूल सामग्री:",
    cleanText(content, 8000) || "(खाली)",
    "",
    "यो JSON ढाँचामा फर्काउनुहोस्:",
    schema,
  ].filter(Boolean).join("\n");
  return { system, user };
}

function parseJsonObject(text) {
  if (!text) return null;
  const fenced = String(text).replace(/```(?:json)?/gi, "").trim();
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(fenced.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function withTimeout(url, options) {
  // AbortSignal.timeout stays armed while the body is read, so a provider that
  // sends headers and then stalls cannot hang the pipeline (the previous timer
  // was cleared as soon as the headers arrived).
  return fetch(url, { ...options, signal: AbortSignal.timeout(env.ai.timeoutMs) });
}

async function callOpenAiCompatible({ system, user }) {
  const endpoint = `${env.ai.baseUrl}/chat/completions`;
  const baseBody = {
    model: env.ai.model,
    temperature: env.ai.temperature,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  };
  const send = (body) => withTimeout(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(env.ai.apiKey ? { Authorization: `Bearer ${env.ai.apiKey}` } : {}),
    },
    body: JSON.stringify(body),
  });
  let response = await send({ ...baseBody, response_format: { type: "json_object" } });
  if (response.status === 400) {
    // Some OpenAI-compatible servers reject response_format — retry plainly.
    response = await send(baseBody);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`provider HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  const data = await response.json();
  return data?.choices?.[0]?.message?.content || "";
}

async function callGemini({ system, user }) {
  // Send the key as a header, not in the URL, so it never lands in proxy or
  // access logs or in error messages that echo the request URL.
  const endpoint = `${env.ai.baseUrl}/models/${env.ai.model}:generateContent`;
  const response = await withTimeout(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env.ai.apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: env.ai.temperature, responseMimeType: "application/json" },
    }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`provider HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  const data = await response.json();
  return data?.candidates?.[0]?.content?.parts?.map((part) => part.text).join("") || "";
}

function normalizeAnalysis(raw, fallback) {
  const source = raw && typeof raw === "object" ? raw : {};
  const pick = (value, fallbackValue) => {
    const text = typeof value === "string" ? value.trim() : "";
    return text || fallbackValue;
  };
  const category = AI_CATEGORIES.includes(source.category) ? source.category : fallback.category;
  const tags = Array.isArray(source.tags)
    ? source.tags.map((tag) => cleanText(tag, 40)).filter(Boolean).slice(0, 8)
    : fallback.tags;
  const confidenceValue = Number(source.confidence);
  return {
    title: cleanText(pick(source.title, fallback.title), 300),
    summary: cleanText(pick(source.summary, fallback.summary), 1000),
    body: pick(source.body, fallback.body).slice(0, 100000),
    category,
    tags: tags.length ? tags : fallback.tags,
    language: cleanText(pick(source.language, fallback.language), 20) || "ne",
    seoTitle: cleanText(pick(source.seo_title, fallback.seoTitle), 300),
    seoDescription: cleanText(pick(source.seo_description, fallback.seoDescription), 1000),
    confidence: Number.isFinite(confidenceValue) ? Math.min(Math.max(confidenceValue, 0), 1) : fallback.confidence,
    notes: cleanText(source.notes, 1000) || fallback.notes,
  };
}

/**
 * Analyze one collected item. Always resolves; on provider failure it returns the
 * offline analysis with the error recorded in `notes`.
 */
export async function analyzeNews(input) {
  const fallback = offlineAnalyze(input);
  if (env.ai.provider === "none" || !env.ai.isConfigured) {
    return fallback;
  }
  const { system, user } = buildPrompt(input);
  try {
    const text = env.ai.provider === "gemini"
      ? await callGemini({ system, user })
      : await callOpenAiCompatible({ system, user });
    const parsed = parseJsonObject(text);
    if (!parsed) throw new Error("provider did not return valid JSON");
    const analysis = normalizeAnalysis(parsed, fallback);
    return {
      ...analysis,
      provider: env.ai.provider,
      model: env.ai.model,
    };
  } catch (error) {
    return {
      ...fallback,
      provider: "offline",
      model: null,
      notes: `AI provider (${env.ai.provider}) असफल: ${error.message}. Offline analyzer प्रयोग गरियो।`,
    };
  }
}

export const __test__ = { guessCategory, extractTags, parseJsonObject, normalizeAnalysis, offlineAnalyze };
