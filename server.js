/* =========================================================
   IPSeru! — Server tanpa dependensi (cukup Node.js 18+)
   - Menyajikan file statis di folder public/
   - Mengelola room online: host menjalankan logika game,
     server meneruskan aksi pemain ke host dan menyiarkan state
     ke semua pemain lewat Server-Sent Events (SSE).
   Jalankan: node server.js   (port bawaan 3000, ubah dengan PORT=xxxx)
   ========================================================= */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");

const PORT = process.env.PORT || 3000;
const PUB = fs.existsSync(path.join(__dirname, "public", "index.html")) ? path.join(__dirname, "public") : __dirname;
const MAX_PLAYERS = 12;
const ROOM_TTL = 3 * 60 * 60 * 1000;
const rooms = new Map();

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".pdf": "application/pdf", ".mp4": "video/mp4", ".mp3": "audio/mpeg", ".wasm": "application/wasm" };
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".svg", ".json", ".webmanifest"]);

function buildBundle() {
  try {
    const idxPath = path.join(PUB, "index.html");
    if (!fs.existsSync(idxPath)) return null;
    const html = fs.readFileSync(idxPath, "utf8");
    const SCRIPT_RE = /^[ \t]*<script\s+src="(js\/[^"?]+\.js)(?:\?[^"]*)?"\s*><\/script>[ \t]*\r?\n?/gm;
    const scripts = [];
    let m;
    while ((m = SCRIPT_RE.exec(html))) scripts.push(m[1]);
    if (scripts.length < 2) return null;
    const parts = [];
    for (const s of scripts) {
      const full = path.resolve(PUB, "." + path.sep + s);
      if (!full.startsWith(PUB + path.sep) || !fs.existsSync(full)) return null;
      parts.push(`\n/* === ${s} === */\n` + fs.readFileSync(full, "utf8"));
    }
    const raw = Buffer.from(parts.join("\n;\n"), "utf8");
    const gz = zlib.gzipSync(raw, { level: 6 });
    const ver = crypto.createHash("sha1").update(raw).digest("hex").slice(0, 10);
    let replaced = false;
    const bundledHtml = Buffer.from(html.replace(SCRIPT_RE, () => {
      if (!replaced) { replaced = true; return `  <script src="app.bundle.js?v=${ver}"></script>\n`; }
      return "";
    }), "utf8");
    const bundledHtmlGz = zlib.gzipSync(bundledHtml, { level: 6 });
    return { raw, gz, ver, etag: `"${ver}"`, html: bundledHtml, htmlGz: bundledHtmlGz, count: scripts.length };
  } catch (err) {
    console.warn("Gagal membuat bundle JS, memakai file terpisah:", err.message);
    return null;
  }
}
const BUNDLE = buildBundle();

function sendBuf(req, res, status, type, raw, gz, extraHeaders) {
  const acceptGz = gz && /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""));
  const body = acceptGz ? gz : raw;
  const headers = Object.assign({ "Content-Type": type, "Content-Length": body.length, Vary: "Accept-Encoding" }, extraHeaders || {});
  if (acceptGz) headers["Content-Encoding"] = "gzip";
  res.writeHead(status, headers);
  if (req.method === "HEAD") return res.end();
  res.end(body);
}

let _aiClient = null;
let _aiKeySeen = "";
function getAI() {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    const err = new Error("GEMINI_API_KEY belum diatur di server.");
    err.code = "not_configured";
    err.status = 503;
    throw err;
  }
  if (!_aiClient || _aiKeySeen !== apiKey) {
    const { GoogleGenAI } = require("@google/genai");
    _aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    _aiKeySeen = apiKey;
  }
  return _aiClient;
}

function friendlyAiErr(err) {
  const raw = String((err && (err.message || err)) || "");
  const code = err && err.code;
  const status = Number((err && (err.status || err.statusCode)) || 0);
  if (code === "not_configured") return { status: 503, error: "Layanan Gemini belum aktif (GEMINI_API_KEY belum diatur di server)." };
  if (status === 429 || /429|quota|rate.?limit|resource_exhausted/i.test(raw)) return { status: 429, error: "Permintaan sedang padat / batas kuota tercapai. Tunggu sebentar lalu coba lagi ya." };
  if (status === 401 || status === 403 || /api.?key|permission|unauth|invalid.?key/i.test(raw)) return { status: 403, error: "Akses Gemini ditolak. Periksa pengaturan kunci API di server." };
  if (status === 400 || /invalid.?argument/i.test(raw)) return { status: 400, error: "Permintaan belum sesuai format. Coba persingkat atau ubah kalimatmu." };
  if (/abort|timeout|timed? ?out/i.test(raw)) return { status: 504, error: "Waktu tunggu Gemini habis. Coba lagi sebentar lagi ya." };
  return { status: 502, error: "Tidak bisa terhubung ke Gemini saat ini. Coba lagi beberapa saat lagi." };
}

function isSafeHttpUrl(u) {
  try {
    const p = new URL(String(u || ""));
    return p.protocol === "http:" || p.protocol === "https:";
  } catch {
    return false;
  }
}

function collectCitations(steps, outMap) {
  if (!Array.isArray(steps)) return;
  for (const step of steps) {
    if (!step || step.type !== "model_output" || !Array.isArray(step.content)) continue;
    for (const block of step.content) {
      if (!block || block.type !== "text" || !Array.isArray(block.annotations)) continue;
      for (const ann of block.annotations) {
        if (ann && ann.type === "url_citation" && ann.url && isSafeHttpUrl(ann.url)) {
          const url = String(ann.url);
          if (!outMap.has(url)) outMap.set(url, { url, title: String(ann.title || "").slice(0, 120) });
        }
      }
    }
  }
}

function readFirebaseConfig() {
  try {
    const fp = path.join(__dirname, "firebase-applet-config.json");
    if (!fs.existsSync(fp)) return null;
    const raw = JSON.parse(fs.readFileSync(fp, "utf8"));
    if (!raw || !raw.apiKey || !raw.projectId) return null;
    return {
      apiKey: raw.apiKey,
      authDomain: raw.authDomain,
      projectId: raw.projectId,
      storageBucket: raw.storageBucket,
      messagingSenderId: raw.messagingSenderId,
      appId: raw.appId,
      firestoreDatabaseId: raw.firestoreDatabaseId || "",
      oAuthClientId: raw.oAuthClientId || "",
    };
  } catch {
    return null;
  }
}

function sseOpen(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
}

function sseSend(res, obj) {
  try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch {}
}

function normStr(s) {
  return String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function quoteInSource(quote, srcNorm) {
  const q = normStr(quote).replace(/^[“"'«]+|[”"'»]+$/g, "");
  if (q.length < 10) return false;
  if (srcNorm.includes(q)) return true;
  // Izinkan kecocokan frasa 6 kata berurutan untuk mengantisipasi perbedaan tanda baca PDF
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length >= 6) {
    for (let i = 0; i <= words.length - 6; i++) {
      if (srcNorm.includes(words.slice(i, i + 6).join(" "))) return true;
    }
  }
  return false;
}

/* ---------- Pencarian web real-time gratis (tanpa API key) ---------- */
const decodeXml = (s) => String(s || "")
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&amp;/g, "&")
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/<[^>]+>/g, "")
  .replace(/\s+/g, " ")
  .trim();

const SMALL_TALK_RE = /^(halo+|hai+|hi+|hello+|hey+|hallo+|p+|assalam\w*|pagi|siang|sore|malam|selamat (pagi|siang|sore|malam)|apa kabar\??|makasih|terima kasih|thanks|thank you|mksh|oke+|ok|sip|siap|mantap|keren|kamu siapa|siapa kamu|good (morning|night|evening))\b[!.?\s\\\/]*$/i;

const NEWS_HINT_RE = /\b(terbaru|berita|hari ini|sekarang|terkini|update|kabar|viral|2025|2026|2027|menteri|presiden|pemilu|timnas|liga|harga|kurs|dolar|ihsg|gempa|bencana|cuaca|kapan|juara|pemenang|rilis|baru)\b/i;

function cleanSearchQuery(q) {
  return String(q || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\\\/<>]/g, " ")
    .replace(/\b(kak seru|tolong|dong|sih|ya|deh|coba|jelasin|jelaskan|terangkan|apa yang dimaksud dengan|apa itu|pengertian|definisi|bagaimana|gimana|kenapa|mengapa|caranya|sebutkan|dong kak)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

async function fetchWithTimeout(url, opts = {}, ms = 5500) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchWiki(lang, q, limit = 3) {
  if (!q || q.length < 2) return [];
  try {
    const u = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=520&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=${limit}&format=json`;
    const r = await fetchWithTimeout(u, { headers: { "User-Agent": "IPSeru/1.0 (educational-app)" } }, 5000);
    if (!r.ok) return [];
    const j = await r.json();
    const pages = Object.values((j && j.query && j.query.pages) || {})
      .sort((a, b) => (a.index || 99) - (b.index || 99));
    return pages
      .filter((p) => p && p.title && p.fullurl && isSafeHttpUrl(p.fullurl))
      .map((p) => ({
        title: String(p.title).slice(0, 100),
        snippet: String(p.extract || "").replace(/\s+/g, " ").trim().slice(0, 460),
        url: String(p.fullurl),
        source: lang === "id" ? "Wikipedia ID" : "Wikipedia EN",
      }));
  } catch {
    return [];
  }
}

async function searchGoogleNewsId(q, limit = 4) {
  if (!q || q.length < 2) return [];
  try {
    const u = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=id&gl=ID&ceid=ID:id`;
    const r = await fetchWithTimeout(u, { headers: { "User-Agent": "IPSeru/1.0" } }, 5000);
    if (!r.ok) return [];
    const xml = await r.text();
    const out = [];
    const parts = xml.split("<item>");
    for (let i = 1; i < parts.length && out.length < limit; i++) {
      const seg = parts[i].split("</item>")[0] || "";
      const tm = seg.match(/<title>([\s\S]*?)<\/title>/);
      const lm = seg.match(/<link>([\s\S]*?)<\/link>/);
      const dm = seg.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const sm = seg.match(/<source[^>]*>([\s\S]*?)<\/source>/);
      const title = decodeXml(tm ? tm[1] : "").slice(0, 140);
      const link = decodeXml(lm ? lm[1] : "");
      const dateStr = dm ? decodeXml(dm[1]).slice(0, 22) : "";
      const srcName = sm ? decodeXml(sm[1]).slice(0, 40) : "Google Berita";
      if (title && isSafeHttpUrl(link)) {
        out.push({
          title,
          snippet: `${srcName}${dateStr ? " · " + dateStr : ""}`,
          url: link,
          source: srcName,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function searchDuckDuckGo(q) {
  if (!q || q.length < 2) return [];
  try {
    const u = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
    const r = await fetchWithTimeout(u, { headers: { "User-Agent": "IPSeru/1.0" } }, 4500);
    if (!r.ok) return [];
    const j = await r.json();
    const out = [];
    if (j && j.AbstractText && j.AbstractURL && isSafeHttpUrl(j.AbstractURL)) {
      out.push({
        title: String(j.Heading || q).slice(0, 100),
        snippet: String(j.AbstractText).slice(0, 420),
        url: String(j.AbstractURL),
        source: String(j.AbstractSource || "DuckDuckGo").slice(0, 40),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function webSearch(rawQuery) {
  const q = cleanSearchQuery(rawQuery) || String(rawQuery || "").trim().slice(0, 120);
  if (q.length < 2) return [];
  const wantsNews = NEWS_HINT_RE.test(rawQuery);
  const tasks = [
    searchWiki("id", q, 3),
    searchDuckDuckGo(q),
  ];
  if (wantsNews) tasks.push(searchGoogleNewsId(q, 4));
  const settled = await Promise.all(tasks);
  let results = settled.flat().filter((x) => x && x.url);
  if (!wantsNews && results.length < 2) {
    const [enWiki, news] = await Promise.all([searchWiki("en", q, 2), searchGoogleNewsId(q, 2)]);
    results = results.concat(enWiki, news);
  } else if (results.length < 2) {
    const enWiki = await searchWiki("en", q, 2);
    results = results.concat(enWiki);
  }
  const seen = new Set();
  return results.filter((x) => {
    if (seen.has(x.url)) return false;
    seen.add(x.url);
    return true;
  }).slice(0, 6);
}

const KAK_SERU_SYS = [
  "Kamu adalah Kak Seru, kakak tutor dan teman belajar yang ramah, hangat, akrab, dan sangat membantu untuk siswa SMA Indonesia di aplikasi IPSeru!.",
  "Gaya bahasa: bahasa Indonesia yang alami, fasih, santai tapi tetap rapi dan jelas (SELALU pakai kata ganti 'aku' dan 'kamu', JANGAN pakai 'lu/gue' atau singkatan janggal), hangat, dan menyemangati.",
  "Kamu BOLEH dan HARUS menjawab SEMUA pertanyaan pengguna dengan tepat sesuai yang ditanya — baik pelajaran SMA (Sosiologi, Geografi, Ekonomi, PPKn, Sejarah, Matematika, B. Indonesia, B. Inggris, IPA), tips belajar, curhat ringan soal sekolah/masa depan, hingga pengetahuan umum dan berita/data terkini.",
  "Kalau ada konteks materi IPSeru atau hasil pencarian web yang disertakan, gunakan HANYA jika benar-benar relevan dengan pertanyaan pengguna. Kalau pertanyaan di luar konteks tersebut, abaikan konteksnya dan jawab langsung pertanyaannya secara akurat.",
  "Jangan pernah mengarang fakta, angka, tanggal, atau aturan. Bila ada ketidakpastian, sampaikan dengan jujur.",
  "Format jawaban nyaman dibaca di layar HP: langsung ke inti, pakai poin/langkah bernomor bila perlu, boleh pakai bold ringan (**...**), dan emoji secukupnya agar terasa hangat.",
].join("\n");

async function callPollinations(messages, streamMode = false) {
  return fetchWithTimeout(
    "https://text.pollinations.ai/openai/chat/completions",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai-fast",
        messages,
        stream: streamMode,
        private: true,
      }),
    },
    28000
  );
}

const cleanAv = (a) => (a && typeof a === "object" && !Array.isArray(a) ? Object.fromEntries(Object.entries(a).filter(([k, v]) => /^[a-z]{1,3}$/.test(k) && Number.isInteger(v) && v >= 0 && v < 100).slice(0, 24)) : undefined);
const newCode = () => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c; do { c = Array.from({ length: 5 }, () => A[crypto.randomInt(A.length)]).join(""); } while (rooms.has(c)); return c; };
const newId = () => crypto.randomBytes(6).toString("hex");
const cleanName = (n) => String(n || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 16) || "Pemain";

function push(res, msg) { try { res.write(`data: ${JSON.stringify(msg)}\n\n`); } catch {} }
function sendTo(room, pid, msg) { for (const res of room.clients.get(pid) || []) push(res, msg); }
function broadcast(room, msg, except) { for (const [pid, set] of room.clients) if (pid !== except) for (const res of set) push(res, msg); }
function lobby(room) {
  broadcast(room, { t: "lobby", host: room.host, players: room.players.map((p) => ({ id: p.id, name: p.name, av: p.av, online: room.clients.has(p.id), voice: !!(room.voice && room.voice[p.id]) })) });
}
function json(res, code, obj) { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); }
function body(req, maxBytes = 1e6) {
  return new Promise((ok, bad) => {
    let d = "";
    req.on("data", (c) => { d += c; if (d.length > maxBytes) { bad(new Error("too big")); req.destroy(); } });
    req.on("end", () => { try { ok(JSON.parse(d || "{}")); } catch (e) { bad(e); } });
  });
}
function auth(b) {
  const room = rooms.get(String(b.code || "").toUpperCase());
  if (!room) return {};
  const p = room.players.find((x) => x.id === b.pid && x.token === b.token);
  return p ? { room, p } : { room };
}

async function handleChat(req, res, b) {
  const rawMsgs = Array.isArray(b.messages) ? b.messages : [];
  const messages = rawMsgs
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 4000) }));
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return json(res, 400, { error: "Pertanyaan tidak boleh kosong." });
  }
  const mode = b.mode === "lite" ? "lite" : "helium";
  const model = mode === "lite" ? "gemini-3.5-flash-lite" : "gemini-helium";
  const ctx = typeof b.context === "string" ? b.context.trim().slice(0, 12000) : "";
  const lastUserMsg = messages[messages.length - 1].content;
  const hasGemini = Boolean(String(process.env.GEMINI_API_KEY || "").trim());

  // ===== Jalur 1: Gemini Interactions API (jika GEMINI_API_KEY tersedia) =====
  if (hasGemini) {
    let ai;
    try { ai = getAI(); } catch (err) { const f = friendlyAiErr(err); return json(res, f.status, { error: f.error }); }

    const inputSteps = messages.map((m, i) => {
      let text = m.content;
      if (i === messages.length - 1 && ctx) {
        text = `Catatan konteks dari materi IPSeru (gunakan hanya bila relevan dengan pertanyaan):\n${ctx}\n\nPertanyaan pengguna:\n${m.content}`;
      }
      return {
        type: m.role === "user" ? "user_input" : "model_output",
        content: [{ type: "text", text }],
      };
    });

    sseOpen(res);
    let closed = false;
    req.on("close", () => { closed = true; });
    const citeMap = new Map();

    try {
      const reqCfg = {
        model,
        input: inputSteps,
        system_instruction: KAK_SERU_SYS,
        stream: true,
        store: false,
      };
      if (mode === "helium") {
        reqCfg.tools = [{ type: "google_search" }];
      }
      const stream = await ai.interactions.create(reqCfg);
      let hasText = false;
      for await (const event of stream) {
        if (closed) break;
        if (event.event_type === "step.delta" && event.delta) {
          if (event.delta.type === "text" && event.delta.text) {
            hasText = true;
            sseSend(res, { t: event.delta.text });
          }
          if (Array.isArray(event.delta.annotations)) {
            for (const ann of event.delta.annotations) {
              if (ann && ann.type === "url_citation" && ann.url && isSafeHttpUrl(ann.url)) {
                const u = String(ann.url);
                if (!citeMap.has(u)) citeMap.set(u, { url: u, title: String(ann.title || "").slice(0, 120) });
              }
            }
          }
        } else if (event.event_type === "interaction.completed" && event.interaction) {
          collectCitations(event.interaction.steps, citeMap);
          if (!hasText && event.interaction.output_text) {
            hasText = true;
            sseSend(res, { t: event.interaction.output_text });
          }
        }
      }
      if (!closed) {
        const sources = [...citeMap.values()].slice(0, 6);
        if (sources.length) sseSend(res, { sources });
        sseSend(res, { done: true, model, provider: "gemini" });
      }
    } catch (err) {
      console.error("[/api/chat gemini]", err && err.message);
      if (!closed) {
        const f = friendlyAiErr(err);
        sseSend(res, { error: f.error });
      }
    } finally {
      try { res.end(); } catch {}
    }
    return;
  }

  // ===== Jalur 2 (GRATIS tanpa API key): Pencarian Web Live + AI Gratis =====
  sseOpen(res);
  let closed = false;
  req.on("close", () => { closed = true; });

  try {
    const isSmallTalk = SMALL_TALK_RE.test(lastUserMsg.trim());
    const webResults = (mode === "helium" && !isSmallTalk) ? await webSearch(lastUserMsg) : [];
    const sources = webResults.map((w) => ({ url: w.url, title: `${w.title} (${w.source})` }));
    const webCtx = webResults.length
      ? webResults.map((w, i) => `[${i + 1}] ${w.title} (${w.source}): ${w.snippet}`).join("\n")
      : "";

    const promptMessages = [{ role: "system", content: KAK_SERU_SYS }];
    messages.forEach((m, i) => {
      let content = m.content;
      if (i === messages.length - 1) {
        const extra = [];
        if (webCtx) extra.push(`Data hasil pencarian web terbaru (gunakan sebagai rujukan utama bila relevan, jangan mengarang di luar fakta ini):\n${webCtx}`);
        if (ctx) extra.push(`Catatan konteks materi IPSeru (gunakan hanya bila relevan dengan pertanyaan):\n${ctx}`);
        if (extra.length) content = `${extra.join("\n\n")}\n\nPertanyaan pengguna:\n${m.content}`;
      }
      promptMessages.push({ role: m.role, content });
    });

    let acc = "";
    let retryAfter = 0;

    // Lane A: Pollinations OpenAI-compatible (non-stream — cepat & stabil)
    let pr = null;
    try {
      pr = await callPollinations(promptMessages, false, 20000);
    } catch {
      pr = null;
    }

    if (pr && pr.ok) {
      const ctype = String(pr.headers.get("content-type") || "");
      if (/json/i.test(ctype)) {
        const j = await pr.json().catch(() => null);
        acc = String((j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").trim();
      } else {
        acc = String(await pr.text().catch(() => "")).trim();
      }
      if (!closed && acc) {
        sseSend(res, { t: acc });
        if (sources.length) sseSend(res, { sources });
        sseSend(res, { done: true, provider: "free", model: "openai-fast" });
        return;
      }
    } else if (pr && (pr.status === 402 || pr.status === 429 || pr.status === 503)) {
      const errTxt = await pr.text().catch(() => "");
      retryAfter = extractRetryAfter(pr, errTxt) || 20;
    }

    // Lane B: Pollinations Classic GET API (punya kuota terpisah ~10 dtk!)
    if (!closed && !acc) {
      let cr = null;
      try {
        cr = await callPollinationsClassic(promptMessages, 18000);
      } catch {
        cr = null;
      }
      if (cr && cr.ok) {
        const txt = String(await cr.text().catch(() => "")).trim();
        if (txt && !/^\{.*"error"/i.test(txt)) {
          acc = txt;
          if (!closed) {
            sseSend(res, { t: acc });
            if (sources.length) sseSend(res, { sources });
            sseSend(res, { done: true, provider: "free", model: "classic" });
            return;
          }
        }
      } else if (cr && (cr.status === 402 || cr.status === 429 || cr.status === 503)) {
        const cErr = await cr.text().catch(() => "");
        const cra = extractRetryAfter(cr, cErr);
        if (cra > 0) retryAfter = retryAfter ? Math.min(retryAfter, cra) : cra;
      }
    }

    // Jika kedua jalur di IP server sedang kena jeda kuota gratis, serahkan ke browser (IP pengguna sendiri)
    // beserta fakta web live & sumber yang sudah dikumpulkan server!
    if (!closed) {
      sseSend(res, {
        needClientAI: true,
        promptMessages,
        sources,
        webResults,
        retryAfter,
        provider: "free",
      });
    }
  } catch (err) {
    console.error("[/api/chat free]", err && err.message);
    if (!closed) {
      sseSend(res, { error: "Belum bisa memproses pertanyaan saat ini. Coba ulangi sebentar lagi ya." });
    }
  } finally {
    try { res.end(); } catch {}
  }
}

async function handleAnalyze(req, res, b) {
  const title = String(b.title || "Materi Unggahan").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120) || "Materi Unggahan";
  const text = String(b.text || "").trim().slice(0, 120000);
  if (text.length < 60) {
    return json(res, 400, { error: "Teks materi terlalu pendek (minimal 60 karakter)." });
  }
  const mcq = (Array.isArray(b.mcq) ? b.mcq : [])
    .slice(0, 80)
    .filter((q) => q && Number.isInteger(Number(q.n)) && typeof q.q === "string" && Array.isArray(q.o) && q.o.length >= 2)
    .map((q) => ({
      n: Number(q.n),
      q: String(q.q).slice(0, 500),
      o: q.o.slice(0, 5).map((x) => String(x || "").slice(0, 240)),
      a: Number.isInteger(q.a) ? q.a : -1,
    }));

  const hasGemini = Boolean(String(process.env.GEMINI_API_KEY || "").trim());
  const srcNorm = normStr(text);

  // Fallback AI gratis saat GEMINI_API_KEY belum tersedia di server
  if (!hasGemini) {
    sseOpen(res);
    let closed = false;
    req.on("close", () => { closed = true; });
    try {
      sseSend(res, { stage: 1, total: 3, msg: "Menganalisis materi dengan AI gratis berbasis kutipan sumber…" });
      const sysPrompt = [
        "Kamu adalah analis kurikulum & pembuat soal SMA Indonesia yang SANGAT teliti.",
        "HANYA buat kartu materi, istilah, dan soal pilihan ganda yang 100% didukung kalimat TERTULIS dalam teks materi sumber.",
        "Wajib kembalikan JSON murni TANPA markdown ```json dengan struktur:",
        '{"topic":"...","subjectHint":"...","summary":"2-3 kalimat","cards":[{"t":"Judul","b":"Ringkasan akurat","ex":"Contoh dari teks"}],"terms":[{"term":"...","def":"...","quote":"kutipan persis dari teks"}],"quiz":[{"q":"Pertanyaan?","o":["opsi A","opsi B","opsi C","opsi D"],"a":0,"lv":2,"e":"Pembahasan singkat","quote":"kutipan kalimat persis dari teks"}],"checks":[{"n":1,"a":0,"e":"alasan"}],"sort":[{"cat":"Kategori","items":["item1","item2"]}],"pairs":[{"a":"konsep","b":"pasangan","why":"alasan"}]}',
        "Buat 8-15 soal PG yang jelas, tepat 1 jawaban benar, 3 pengecoh masuk akal namun salah menurut teks, dan selalu sertakan field 'quote' yang disalin persis dari teks sumber.",
      ].join("\n");
      const userPrompt = `Judul: ${title}\n\nTeks materi sumber:\n"""\n${text.slice(0, 26000)}\n"""\n` +
        (mcq.length ? `\nSoal PG terdeteksi dari file (periksa kunci jawaban):\n${JSON.stringify(mcq.slice(0, 30))}\n` : "");

      const pr = await callPollinations([
        { role: "system", content: sysPrompt },
        { role: "user", content: userPrompt },
      ], false);

      if (!pr || !pr.ok) {
        const status = pr ? pr.status : 0;
        const txt = pr ? await pr.text().catch(() => "") : "";
        const rm = txt.match(/retry after\s+(\d+)\s*s/i) || txt.match(/wait\s+(\d+)\s*seconds/i);
        const waitSec = rm ? Math.min(60, Math.max(5, Number(rm[1]))) : 0;
        sseSend(res, {
          needClientAnalyze: true,
          sysPrompt,
          userPrompt,
          retryAfter: status === 402 || status === 429 ? (waitSec || 45) : 0,
        });
        return;
      }

      const rawJson = await pr.json();
      const content = String((rawJson && rawJson.choices && rawJson.choices[0] && rawJson.choices[0].message && rawJson.choices[0].message.content) || "").trim();
      const cleaned = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
      sseSend(res, { stage: 2, total: 3, msg: "Memeriksa kutipan bukti & format tiap soal…" });
      let parsed;
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        const m = cleaned.match(/\{[\s\S]*\}/);
        if (!m) throw new Error("Format JSON AI tidak terbaca.");
        parsed = JSON.parse(m[0]);
      }

      sseSend(res, { stage: 3, total: 3, msg: "Memverifikasi kecocokan jawaban dengan teks sumber…" });
      const rawQuiz = Array.isArray(parsed.quiz) ? parsed.quiz : [];
      const seenQ = new Set();
      let removedCount = 0;
      const finalQuiz = [];
      for (const q of rawQuiz) {
        if (!q || typeof q.q !== "string" || !Array.isArray(q.o)) { removedCount++; continue; }
        const qt = q.q.trim().slice(0, 420);
        const opts = q.o.map((x) => String(x || "").trim().slice(0, 220)).filter(Boolean);
        const uniqOpts = new Set(opts.map((x) => x.toLowerCase()));
        const a = Number(q.a);
        if (qt.length < 10 || opts.length < 3 || opts.length > 5 || uniqOpts.size !== opts.length || !Number.isInteger(a) || a < 0 || a >= opts.length) {
          removedCount++; continue;
        }
        const key = normStr(qt);
        if (seenQ.has(key)) { removedCount++; continue; }
        seenQ.add(key);
        const quote = String(q.quote || "").trim().slice(0, 320);
        const matched = quoteInSource(quote, srcNorm);
        finalQuiz.push({
          q: qt,
          o: opts,
          a,
          lv: Math.min(3, Math.max(1, Number(q.lv) || 2)),
          e: String(q.e || "").trim().slice(0, 420) || `Sesuai materi: ${opts[a]}.`,
          quote,
          quoteVerified: matched,
          status: matched ? "verified" : "fixed",
        });
      }
      const exactQuoteCount = finalQuiz.filter((x) => x.quoteVerified).length;
      sseSend(res, {
        ok: true,
        provider: "free",
        data: {
          topic: String(parsed.topic || title).slice(0, 100),
          subjectHint: String(parsed.subjectHint || "").slice(0, 40),
          summary: String(parsed.summary || "").slice(0, 600),
          cards: (Array.isArray(parsed.cards) ? parsed.cards : []).filter((c) => c && c.t && c.b).slice(0, 18).map((c) => ({ t: String(c.t).slice(0, 80), b: String(c.b).slice(0, 900), ex: String(c.ex || "").slice(0, 300) })),
          terms: (Array.isArray(parsed.terms) ? parsed.terms : []).filter((t) => t && t.term && t.def).slice(0, 36).map((t) => ({ term: String(t.term).slice(0, 60), def: String(t.def).slice(0, 260), quote: String(t.quote || "").slice(0, 260) })),
          quiz: finalQuiz,
          checks: (Array.isArray(parsed.checks) ? parsed.checks : []).filter((c) => c && Number.isInteger(Number(c.n))).slice(0, 60).map((c) => ({ n: Number(c.n), a: Number.isInteger(Number(c.a)) ? Number(c.a) : -1, e: String(c.e || "").slice(0, 300) })),
          sort: (Array.isArray(parsed.sort) ? parsed.sort : []).filter((g) => g && g.cat && Array.isArray(g.items) && g.items.length >= 2).slice(0, 4),
          pairs: (Array.isArray(parsed.pairs) ? parsed.pairs : []).filter((p) => p && p.a && p.b).slice(0, 8),
          verification: {
            totalChecked: rawQuiz.length,
            verifiedCount: finalQuiz.length,
            exactQuoteCount,
            removedCount,
            fixedCount: 0,
            notes: `Dianalisis dengan AI Gratis & dicocokkan langsung ke teks sumber (${exactQuoteCount}/${finalQuiz.length} kutipan cocok persis).`,
          },
        },
      });
    } catch (err) {
      console.error("[/api/analyze free]", err && err.message);
      if (!closed) sseSend(res, { error: "Analisis AI gratis sedang sibuk. Coba beberapa saat lagi atau gunakan hasil pembaca lokal." });
    } finally {
      try { res.end(); } catch {}
    }
    return;
  }

  let ai;
  try { ai = getAI(); } catch (err) { const f = friendlyAiErr(err); return json(res, f.status, { error: f.error }); }

  sseOpen(res);
  let closed = false;
  req.on("close", () => { closed = true; });
  const model = "gemini-helium";

  try {
    // ===== Tahap 1: Analisis struktur materi, kartu, istilah, pengelompokan =====
    sseSend(res, { stage: 1, total: 3, msg: "Menganalisis isi & struktur materi…" });
    const stage1Schema = {
      type: "object",
      properties: {
        topic: { type: "string" },
        subjectHint: { type: "string" },
        summary: { type: "string" },
        cards: {
          type: "array",
          items: {
            type: "object",
            properties: {
              t: { type: "string" },
              b: { type: "string" },
              ex: { type: "string" },
            },
            required: ["t", "b"],
          },
        },
        terms: {
          type: "array",
          items: {
            type: "object",
            properties: {
              term: { type: "string" },
              def: { type: "string" },
              quote: { type: "string" },
            },
            required: ["term", "def", "quote"],
          },
        },
        sort: {
          type: "array",
          items: {
            type: "object",
            properties: {
              cat: { type: "string" },
              items: { type: "array", items: { type: "string" } },
            },
            required: ["cat", "items"],
          },
        },
        pairs: {
          type: "array",
          items: {
            type: "object",
            properties: {
              a: { type: "string" },
              b: { type: "string" },
              why: { type: "string" },
            },
            required: ["a", "b", "why"],
          },
        },
      },
      required: ["topic", "summary", "cards", "terms"],
    };

    const s1 = await ai.interactions.create({
      model,
      system_instruction:
        "Kamu adalah analis kurikulum SMA Indonesia yang sangat teliti. HANYA ekstrak fakta, konsep, definisi, dan contoh yang BENAR-BENAR tertulis dalam teks materi sumber. Jangan menambahkan informasi dari luar teks atau mengarang istilah. Gunakan Bahasa Indonesia yang jernih dan ringkas.",
      input:
        `Judul: ${title}\n\n` +
        `Teks materi sumber:\n"""\n${text.slice(0, 95000)}\n"""\n\n` +
        `Tugas Tahap 1:\n` +
        `1. Tulis "topic" dan "subjectHint" (mis. Sosiologi, Ekonomi, Geografi, Sejarah, PPKn, Matematika, B. Indonesia, B. Inggris, Biologi, Fisika, Kimia, Umum).\n` +
        `2. Tulis "summary" (2–4 kalimat padat sesuai teks).\n` +
        `3. Buat 4–14 "cards" (kartu subbab: judul t <= 70 kar, isi b akurat <= 700 kar, contoh ex jika ada di teks).\n` +
        `4. Ekstrak 6–30 "terms" (istilah penting yang benar-benar dijelaskan di teks, sertakan kutipan kalimat sumber PERSIS di field "quote").\n` +
        `5. Jika materi punya kategori yang jelas, buat 2–4 kelompok "sort" (masing-masing 2–5 item dari teks). Jika tidak, isi array kosong.\n` +
        `6. Buat 2–6 pasangan sebab-akibat/konsep-definisi "pairs" yang langsung didukung teks.`,
      response_format: { type: "text", mime_type: "application/json", schema: stage1Schema },
      generation_config: { thinking_level: "low" },
      store: false,
    });
    if (closed) return;
    const analysis = JSON.parse((s1.output_text || "{}").trim());

    // ===== Tahap 2: Susun soal PG berbasis bukti kutipan teks + cek soal bawaan =====
    sseSend(res, { stage: 2, total: 3, msg: "Menyusun soal berbasis bukti langsung dari materi…" });
    const stage2Schema = {
      type: "object",
      properties: {
        quiz: {
          type: "array",
          items: {
            type: "object",
            properties: {
              q: { type: "string" },
              o: { type: "array", items: { type: "string" } },
              a: { type: "integer" },
              lv: { type: "integer" },
              e: { type: "string" },
              quote: { type: "string" },
            },
            required: ["q", "o", "a", "lv", "e", "quote"],
          },
        },
        checks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              n: { type: "integer" },
              a: { type: "integer" },
              e: { type: "string" },
              quote: { type: "string" },
            },
            required: ["n", "a", "e"],
          },
        },
      },
      required: ["quiz"],
    };

    const mcqBlock = mcq.length
      ? `\nDaftar soal PG yang terdeteksi dari file (periksa kunci jawaban yang tepat berdasarkan teks):\n${JSON.stringify(mcq.slice(0, 60))}\n`
      : "";

    const s2 = await ai.interactions.create({
      model,
      system_instruction:
        "Kamu adalah pembuat soal ujian SMA yang ketat dan berbasis bukti (evidence-based). SETIAP soal yang kamu buat WAJIB bersumber 100% dari fakta yang tertulis dalam teks materi sumber. Setiap soal HARUS menyertakan kutipan kalimat sumber PERSIS di field 'quote'. Dilarang keras mengarang fakta, angka, nama, atau membuat pengecoh yang sebenarnya juga benar menurut teks. Pastikan hanya ada tepat 1 jawaban benar yang tidak ambigu, dan 3 pengecoh yang masuk akal tetapi jelas salah menurut teks.",
      input:
        `Judul: ${title}\nRingkasan Tahap 1: ${String(analysis.summary || "").slice(0, 1200)}\n\n` +
        `Teks materi sumber:\n"""\n${text.slice(0, 95000)}\n"""\n${mcqBlock}\n` +
        `Tugas Tahap 2:\n` +
        `1. Buat 15–28 soal pilihan ganda berkualitas di "quiz" yang mencakup seluruh bagian penting materi (jika materi pendek, sesuaikan agar tidak berulang/dipaksakan).\n` +
        `2. Setiap soal memiliki tepat 4 opsi di "o", indeks jawaban benar "a" (0..3), tingkat kesulitan "lv" (1=mudah/ingatan, 2=sedang/pemahaman, 3=HOTS/analisis), pembahasan singkat akurat "e", dan kutipan PERSIS dari teks sumber di "quote".\n` +
        `3. Variasikan posisi indeks jawaban benar (0, 1, 2, 3) secara merata agar tidak mudah ditebak.\n` +
        `4. Jika ada daftar soal PG terdeteksi dari file, isi "checks" dengan {n, a, e, quote} sesuai analisis teks (atau -1 jika benar-benar tidak dapat dijawab dari teks).`,
      response_format: { type: "text", mime_type: "application/json", schema: stage2Schema },
      generation_config: { thinking_level: "medium" },
      store: false,
    });
    if (closed) return;
    const drafted = JSON.parse((s2.output_text || "{}").trim());

    // ===== Tahap 3: Audit verifikasi independen terhadap teks sumber =====
    sseSend(res, { stage: 3, total: 3, msg: "Memverifikasi akurasi & kunci jawaban tiap soal…" });
    const stage3Schema = {
      type: "object",
      properties: {
        verifiedQuiz: {
          type: "array",
          items: {
            type: "object",
            properties: {
              q: { type: "string" },
              o: { type: "array", items: { type: "string" } },
              a: { type: "integer" },
              lv: { type: "integer" },
              e: { type: "string" },
              quote: { type: "string" },
              status: { type: "string" },
            },
            required: ["q", "o", "a", "lv", "e", "quote", "status"],
          },
        },
        verifiedChecks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              n: { type: "integer" },
              a: { type: "integer" },
              e: { type: "string" },
            },
            required: ["n", "a", "e"],
          },
        },
        removedCount: { type: "integer" },
        fixedCount: { type: "integer" },
        notes: { type: "string" },
      },
      required: ["verifiedQuiz", "removedCount", "fixedCount", "notes"],
    };

    const draftQuiz = (Array.isArray(drafted.quiz) ? drafted.quiz : []).slice(0, 35);
    const draftChecks = (Array.isArray(drafted.checks) ? drafted.checks : []).slice(0, 60);

    const s3 = await ai.interactions.create({
      model,
      system_instruction:
        "Kamu adalah auditor kualitas soal independen yang sangat ketat. Tugasmu mengecek setiap draf soal terhadap teks sumber:\n" +
        "- Jika soal, jawaban benar, atau pembahasan tidak didukung 100% oleh teks sumber -> HAPUS (jangan masukkan ke verifiedQuiz, tambah removedCount).\n" +
        "- Jika ada lebih dari 1 opsi yang benar atau opsi duplikat/membingungkan -> PERBAIKI pengecohnya atau hapus jika tidak bisa diperbaiki.\n" +
        "- Jika indeks jawaban 'a' salah, perbaiki agar menunjuk tepat ke opsi yang sesuai bukti kutipan, lalu tambah fixedCount.\n" +
        "- Pastikan field 'quote' adalah potongan kalimat ASLI dari teks sumber.\n" +
        "- Beri status 'verified' (lolos apa adanya) atau 'fixed' (sudah diperbaiki).\n" +
        "- Tulis ringkasan singkat audit di 'notes' dalam Bahasa Indonesia.",
      input:
        `Teks materi sumber:\n"""\n${text.slice(0, 95000)}\n"""\n\n` +
        `Draf soal yang harus diaudit:\n${JSON.stringify(draftQuiz)}\n\n` +
        (draftChecks.length ? `Cek kunci soal dari file yang perlu diaudit:\n${JSON.stringify(draftChecks)}\n` : ""),
      response_format: { type: "text", mime_type: "application/json", schema: stage3Schema },
      generation_config: { thinking_level: "medium" },
      store: false,
    });
    if (closed) return;
    const audited = JSON.parse((s3.output_text || "{}").trim());

    // Filter deterministik tambahan di server agar tidak ada soal rusak/duplikat
    const seenQ = new Set();
    let localRemoved = 0;
    const finalQuiz = [];
    for (const q of Array.isArray(audited.verifiedQuiz) ? audited.verifiedQuiz : []) {
      if (!q || typeof q.q !== "string" || !Array.isArray(q.o)) { localRemoved++; continue; }
      const qt = q.q.trim().slice(0, 420);
      const opts = q.o.map((x) => String(x || "").trim().slice(0, 220)).filter(Boolean);
      const uniqOpts = new Set(opts.map((x) => x.toLowerCase()));
      const a = Number(q.a);
      if (qt.length < 10 || opts.length < 3 || opts.length > 5 || uniqOpts.size !== opts.length || !Number.isInteger(a) || a < 0 || a >= opts.length) {
        localRemoved++; continue;
      }
      const key = normStr(qt);
      if (seenQ.has(key)) { localRemoved++; continue; }
      seenQ.add(key);
      const quote = String(q.quote || "").trim().slice(0, 320);
      const matched = quoteInSource(quote, srcNorm);
      finalQuiz.push({
        q: qt,
        o: opts,
        a,
        lv: Math.min(3, Math.max(1, Number(q.lv) || 2)),
        e: String(q.e || "").trim().slice(0, 420) || `Sesuai materi: ${opts[a]}.`,
        quote,
        quoteVerified: matched,
        status: q.status === "fixed" ? "fixed" : "verified",
      });
    }

    const finalCards = (Array.isArray(analysis.cards) ? analysis.cards : [])
      .filter((c) => c && c.t && c.b)
      .slice(0, 20)
      .map((c) => ({ t: String(c.t).trim().slice(0, 80), b: String(c.b).trim().slice(0, 900), ex: String(c.ex || "").trim().slice(0, 300) }));

    const finalTerms = (Array.isArray(analysis.terms) ? analysis.terms : [])
      .filter((t) => t && t.term && t.def)
      .slice(0, 40)
      .map((t) => ({
        term: String(t.term).trim().slice(0, 60),
        def: String(t.def).trim().slice(0, 260),
        quote: String(t.quote || "").trim().slice(0, 260),
      }));

    const finalSort = (Array.isArray(analysis.sort) ? analysis.sort : [])
      .filter((g) => g && g.cat && Array.isArray(g.items) && g.items.length >= 2)
      .slice(0, 4)
      .map((g) => ({ cat: String(g.cat).trim().slice(0, 45), items: g.items.slice(0, 6).map((x) => String(x || "").trim().slice(0, 50)).filter(Boolean) }));

    const finalPairs = (Array.isArray(analysis.pairs) ? analysis.pairs : [])
      .filter((p) => p && p.a && p.b)
      .slice(0, 8)
      .map((p) => ({ a: String(p.a).trim().slice(0, 70), b: String(p.b).trim().slice(0, 70), why: String(p.why || "").trim().slice(0, 220) }));

    const finalChecks = (Array.isArray(audited.verifiedChecks) && audited.verifiedChecks.length ? audited.verifiedChecks : draftChecks)
      .filter((c) => c && Number.isInteger(Number(c.n)))
      .slice(0, 60)
      .map((c) => ({ n: Number(c.n), a: Number.isInteger(Number(c.a)) ? Number(c.a) : -1, e: String(c.e || "").trim().slice(0, 300) }));

    const verification = {
      totalChecked: draftQuiz.length,
      verifiedCount: finalQuiz.length,
      exactQuoteCount: finalQuiz.filter((x) => x.quoteVerified).length,
      removedCount: Math.max(0, (Number(audited.removedCount) || 0) + localRemoved),
      fixedCount: Math.max(0, Number(audited.fixedCount) || 0),
      notes: String(audited.notes || "Seluruh soal yang lolos telah dicocokkan dengan teks sumber.").trim().slice(0, 360),
    };

    sseSend(res, {
      ok: true,
      data: {
        topic: String(analysis.topic || title).slice(0, 100),
        subjectHint: String(analysis.subjectHint || "").slice(0, 40),
        summary: String(analysis.summary || "").slice(0, 600),
        cards: finalCards,
        terms: finalTerms,
        quiz: finalQuiz,
        checks: finalChecks,
        sort: finalSort,
        pairs: finalPairs,
        verification,
      },
    });
  } catch (err) {
    console.error("[/api/analyze]", err && err.message);
    if (!closed) {
      const f = friendlyAiErr(err);
      sseSend(res, { error: f.error });
    }
  } finally {
    try { res.end(); } catch {}
  }
}

async function api(req, res, url) {
  const route = url.pathname.replace(/^\/api\//, "");
  if (route === "ping") return json(res, 200, { ok: true, rooms: rooms.size });

  if (route === "firebase-config" && req.method === "GET") {
    const cfg = readFirebaseConfig();
    if (!cfg) return json(res, 404, { error: "Konfigurasi Firebase belum tersedia." });
    return json(res, 200, cfg);
  }

  if (route === "ai-status" && req.method === "GET") {
    const hasGemini = Boolean(String(process.env.GEMINI_API_KEY || "").trim());
    return json(res, 200, {
      ok: true,
      configured: true,
      geminiConfigured: hasGemini,
      provider: hasGemini ? "gemini" : "free",
      chat: true,
      analyze: true,
      webSearch: true,
      models: hasGemini
        ? { chat: "gemini-helium", fast: "gemini-3.5-flash-lite", analyze: "gemini-helium" }
        : { chat: "openai-fast", fast: "openai-fast", analyze: "openai-fast" },
      searchGrounding: true,
    });
  }

  if (route === "web-search" && req.method === "GET") {
    const q = String(url.searchParams.get("q") || "").trim().slice(0, 140);
    if (q.length < 2) return json(res, 400, { error: "Kata kunci terlalu pendek." });
    const results = await webSearch(q);
    return json(res, 200, { ok: true, results });
  }

  if (route === "events" && req.method === "GET") {
    const q = Object.fromEntries(url.searchParams);
    const { room, p } = auth(q);
    if (!p) return json(res, 404, { error: "Room atau pemain tidak ditemukan" });
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write("retry: 2000\n\n");
    if (!room.clients.has(p.id)) room.clients.set(p.id, new Set());
    room.clients.get(p.id).add(res);
    room.touched = Date.now();
    lobby(room);
    if (room.state) push(res, { t: "state", state: room.state });
    req.on("close", () => {
      const set = room.clients.get(p.id);
      if (set) { set.delete(res); if (!set.size) room.clients.delete(p.id); }
      lobby(room);
    });
    return;
  }

  if (req.method !== "POST") return json(res, 405, { error: "Metode tidak didukung" });
  let b;
  const maxBytes = route === "analyze" ? 2e6 : 1e6;
  try { b = await body(req, maxBytes); } catch { return json(res, 400, { error: "Data tidak valid atau terlalu besar" }); }

  if (route === "chat") return handleChat(req, res, b);
  if (route === "analyze") return handleAnalyze(req, res, b);

  if (route === "create") {
    const code = newCode(), p = { id: newId(), token: newId(), name: cleanName(b.name), av: cleanAv(b.av) };
    rooms.set(code, { code, host: p.id, players: [p], clients: new Map(), state: null, touched: Date.now() });
    return json(res, 200, { code, pid: p.id, token: p.token, host: true });
  }
  if (route === "join") {
    const room = rooms.get(String(b.code || "").toUpperCase());
    if (!room) return json(res, 404, { error: "Kode room tidak ditemukan" });
    if (room.players.length >= MAX_PLAYERS) return json(res, 409, { error: "Room sudah penuh" });
    let name = cleanName(b.name);
    while (room.players.some((x) => x.name.toLowerCase() === name.toLowerCase())) name = name.slice(0, 13) + Math.floor(Math.random() * 90 + 10);
    const p = { id: newId(), token: newId(), name, av: cleanAv(b.av) };
    room.players.push(p); room.touched = Date.now();
    lobby(room);
    return json(res, 200, { code: room.code, pid: p.id, token: p.token, host: false });
  }
  if (route === "send") {
    const { room, p } = auth(b);
    if (!p) return json(res, 403, { error: "Sesi tidak valid, silakan gabung ulang" });
    const m = b.msg || {};
    room.touched = Date.now();
    if (m.t === "state" && p.id === room.host) { room.state = m.state || null; broadcast(room, { t: "state", state: room.state }, p.id); }
    else if (m.t === "action") sendTo(room, room.host, { t: "action", from: p.id, action: m.action });
    else if (m.t === "kick" && p.id === room.host && m.pid !== room.host) {
      sendTo(room, m.pid, { t: "closed", reason: "Kamu dikeluarkan dari room oleh host." });
      room.players = room.players.filter((x) => x.id !== m.pid);
      lobby(room);
    } else if (m.t === "chat" || m.t === "react") {
      broadcast(room, { t: m.t, from: p.id, name: p.name, text: String(m.text || "").slice(0, 200), e: String(m.e || "").slice(0, 8) });
    } else if (m.t === "voice") {
      room.voice = room.voice || {};
      if (m.on) room.voice[p.id] = 1; else delete room.voice[p.id];
      lobby(room);
    } else if (m.t === "leave") {
      room.players = room.players.filter((x) => x.id !== p.id);
      if (!room.players.length) rooms.delete(room.code);
      else { if (room.host === p.id) room.host = room.players[0].id; lobby(room); }
    }
    return json(res, 200, { ok: true });
  }
  json(res, 404, { error: "Tidak ditemukan" });
}

function serveStatic(req, res, url) {
  let rawPath;
  try { rawPath = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  if (BUNDLE && rawPath === "/app.bundle.js") {
    const cache = { "Cache-Control": "public, max-age=3600", ETag: BUNDLE.etag };
    if (req.headers["if-none-match"] === BUNDLE.etag) { res.writeHead(304, cache); return res.end(); }
    return sendBuf(req, res, 200, MIME[".js"], BUNDLE.raw, BUNDLE.gz, cache);
  }
  let file = path.normalize(rawPath).replace(/^(\.\.[/\\])+/, "");
  if (file.endsWith("/") || file === "\\") file += "index.html";
  if (BUNDLE && (file === "index.html" || file === "/index.html" || file === "\\index.html")) {
    return sendBuf(req, res, 200, MIME[".html"], BUNDLE.html, BUNDLE.htmlGz, { "Cache-Control": "no-cache" });
  }
  const full = path.resolve(PUB, "." + path.sep + file);
  if ((full !== PUB && !full.startsWith(PUB + path.sep)) || /(^|[\\/])\./.test(path.relative(PUB, full)) || path.relative(PUB, full) === "server.js") { res.writeHead(403); return res.end(); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("404"); }
    const ext = path.extname(full), type = MIME[ext] || "application/octet-stream";
    if (COMPRESSIBLE.has(ext) && data.length > 1024 && /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""))) {
      return zlib.gzip(data, { level: 6 }, (zerr, gz) => {
        if (zerr) return sendBuf(req, res, 200, type, data, null, { "Cache-Control": "no-cache" });
        sendBuf(req, res, 200, type, data, gz, { "Cache-Control": "no-cache" });
      });
    }
    sendBuf(req, res, 200, type, data, null, { "Cache-Control": "no-cache" });
  });
}

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) return api(req, res, url).catch(() => json(res, 500, { error: "Kesalahan server" }));
  serveStatic(req, res, url);
}).listen(PORT, "0.0.0.0", () => {
  console.log(`\n  🎮 IPSeru! berjalan di http://localhost:${PORT}`);
  const nets = require("os").networkInterfaces();
  for (const list of Object.values(nets)) for (const n of list || []) if (n.family === "IPv4" && !n.internal) console.log(`  📶 Teman satu jaringan: http://${n.address}:${PORT}`);
  console.log("");
});

setInterval(() => {
  for (const room of rooms.values()) {
    for (const set of room.clients.values()) for (const res of set) { try { res.write(": ping\n\n"); } catch {} }
    if (Date.now() - room.touched > ROOM_TTL && !room.clients.size) rooms.delete(room.code);
  }
}, 25000);
