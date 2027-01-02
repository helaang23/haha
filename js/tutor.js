/* =========================================================
   IPSeru! — 🤖 Kak Seru (tutor terintegrasi) + 📮 Kotak Saran
   - Tutor bawaan (offline): mencari jawaban di kartu materi, glosarium,
     soal + pembahasan semua bab (TF-IDF sederhana), memberi latihan soal,
     dan menghitung ekspresi matematika sederhana.
   - Mode AI (Claude): aktif otomatis bila proxy IPSeru terpasang
     (window.IPSERU_CFG.proxy). Materi yang relevan ikut dikirim sebagai konteks.
   - Kotak saran: dikirim ke WhatsApp admin lewat proxy; bila belum bisa,
     disimpan di perangkat dan dikirim ulang otomatis.
   ========================================================= */
(function () {
  const W = (window.APP_EXT = window.APP_EXT || []);
  W.push(function (A) {
    const { store, route, toast, el: app } = A;
    const esc = (s) => U.esc(s);
    const PX = () => String((window.IPSERU_CFG || {}).proxy || "").replace(/\/$/, "");
    const HIST = "ipseru-tutor", SQ = "ipseru-saran-q";

    /* ---------------- Indeks materi ---------------- */
    const STOP = new Set("yang dan di ke dari ini itu dengan untuk pada adalah dalam tidak atau juga akan oleh sebagai karena bisa ada lebih para agar kita kamu saya aku apa apakah bagaimana mengapa kenapa siapa kapan dimana mana jelaskan tolong dong sih ya kak jadi seperti maksud arti pengertian definisi contoh contohnya sebutkan apa saja the a an of to in is are what how why which who for and or be".split(" "));
    const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s-]/g, " ");
    const stem = (w) => w.length > 5 ? w.replace(/(nya|lah|kah|pun)$/, "").replace(/^(meng|meny|mem|men|me|peng|peny|pem|pen|pe|ber|ter|di|ke|se)(?=[a-z]{4})/, "").replace(/(kan|an|i)$/, (m, x, o, str) => str.length > 6 ? "" : m) : w;
    const toks = (s) => norm(s).split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
    let IDX = null;
    function build() {
      const docs = [];
      const sn = (id) => { const s = U.subj(id); return s ? s.name : id; };
      for (const c of CONTENT.chapters) {
        const base = { ch: c.id, chT: c.title, sub: sn(c.subject), icon: c.icon };
        (c.cards || []).forEach((k) => docs.push({ ...base, kind: "materi", title: k.t, text: k.b, ex: k.ex }));
        (c.terms || []).forEach((t) => { const [a, b] = Array.isArray(t) ? t : String(t).split(" = "); if (a && b) docs.push({ ...base, kind: "istilah", title: a, text: b, boost: 1.6 }); });
        (c.quiz || []).concat(c.hots || []).forEach((q) => { if (q && q.q && q.o) docs.push({ ...base, kind: "soal", title: q.q, text: "Jawaban: " + q.o[q.a] + (q.e ? ". " + q.e : ""), boost: 0.7 }); });
      }
      const df = new Map();
      docs.forEach((d) => { d.tk = toks(d.title + " " + d.title + " " + d.text); d.tf = new Map(); d.tk.forEach((w) => d.tf.set(w, (d.tf.get(w) || 0) + 1)); d.tt = new Set(toks(d.title)); new Set(d.tk).forEach((w) => df.set(w, (df.get(w) || 0) + 1)); });
      IDX = { docs, df, N: docs.length };
    }
    function search(q, chId, n = 6) {
      if (!IDX) build();
      const qt = [...new Set(toks(q))]; if (!qt.length) return [];
      const { docs, df, N } = IDX;
      const res = [];
      for (const d of docs) {
        let s = 0, hit = 0;
        for (const w of qt) { const tf = d.tf.get(w); if (tf) { hit++; s += (1 + Math.log(tf)) * Math.log(1 + N / df.get(w)) * (d.tt.has(w) ? 1.8 : 1); } }
        if (!hit) continue;
        s *= (d.boost || 1) * (hit / qt.length) * (chId && d.ch === chId ? 1.5 : 1);
        res.push([s, d]);
      }
      return res.sort((a, b) => b[0] - a[0]).slice(0, n).map((x) => ({ ...x[1], score: x[0] }));
    }

    /* ---------------- Mesin jawaban offline ---------------- */
    const curCh = () => { const m = location.hash.match(/^#\/(?:bab|bank|hots|kuis|main|materi)\/([\w-]+)/); return m && U.ch(m[1]) ? m[1] : null; };
    function calc(q) {
      const e = q.replace(/,/g, ".").replace(/×|x(?=\s*\d)/gi, "*").replace(/÷|:/g, "/").replace(/\^/g, "**").replace(/akar\s*\(?\s*([\d.]+)\s*\)?/gi, "Math.sqrt($1)").replace(/(\d+(?:\.\d+)?)\s*%/g, "($1/100)");
      const body = e.replace(/^(berapa|hitung|hasil)\s*/i, "").replace(/[=?]\s*$/, "").trim();
      if (!/^[\d\s.+\-*/()]*(Math\.sqrt\([\d.]+\)[\d\s.+\-*/()]*)*$/.test(body) || !/\d\s*[-+*/]|sqrt/.test(body)) return null;
      try { const v = Function('"use strict";return (' + body + ")")(); if (typeof v === "number" && isFinite(v)) return `🧮 ${esc(q.replace(/[=?]\s*$/, ""))} = <b>${+v.toFixed(6)}</b>`; } catch {}
      return null;
    }
    let pend = null; // latihan soal yang sedang ditanyakan
    function practice(chId) {
      const c = U.ch(chId) || CONTENT.chapters[Math.floor(Math.random() * CONTENT.chapters.length)];
      const pool = [].concat(c.quiz || [], c.tq || [], c.hots || [], c.xq || []).filter((x) => x && x.q && x.o && x.o.length > 1);
      const q = pool[Math.floor(Math.random() * pool.length)];
      const o = q.o, a = q.a, e = q.e, t = q.q;
      pend = { a, o, e, ch: c.id };
      return `📝 <b>Latihan ${esc(c.title)}</b><br>${esc(t)}<br>${o.map((x, i) => `<b>${"ABCDE"[i]}.</b> ${esc(x)}`).join("<br>")}<br><small>Balas dengan huruf jawabanmu (A/B/C…).</small>`;
    }
    /* ---- jawaban hangat & sesuai maksud pertanyaan ---- */
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const OPEN = ["Oke, kita bahas pelan-pelan ya 😊", "Siap! Gampangnya begini 👇", "Pertanyaan bagus! 👍", "Sip, aku jelasin step by step ya.", "Yuk, kita urai bareng 🙌"];
    const CLOSE = ["Masih ada yang bikin bingung? Tanya lagi aja, santai 😉", "Mau coba latihan soalnya? Ketik <b>soal</b> ya 💪", "Kalau mau versi lebih detail, ketik <b>jelasin lagi</b>.", "Semangat! Kamu pasti bisa 🔥"];
    const sents = (t) => String(t || "").replace(/\s+/g, " ").replace(/(\S+)([.!?;])\s+(?=[A-Z0-9“"(])/g, (m, w, p) => /^([A-Z]|[A-Z]\.[A-Z]|dr|Dr|Prof|K\.H|H|St|No|hlm|dll|dsb|tsb|Rp)$/.test(w) && p === "." ? m : w + p + "\u0001").split("\u0001").map((x) => x.trim()).filter((x) => x.length > 3);
    let lastTopic = "";
    const QW = /\b(apa(kah)?|itu|yang|dimaksud|dengan|maksudnya|pengertian|definisi|arti(nya)?|jelaskan|jelasin|terangkan|tolong|dong|sih|kak|ya|deh|coba|tentang|mengenai|disebut|adalah|merupakan|tuh|nih)\b/g;
    function topicOf(t) { return norm(t).replace(QW, " ").replace(/\b(beda(nya)?|perbedaan|persamaan|antara|vs|versus|kenapa|mengapa|bagaimana|gimana|cara|langkah|proses|tahap(an)?|contoh(nya)?|misalnya|sebutkan|apa saja|jenis|macam|ciri|faktor|fungsi|tujuan|penyebab|dampak|akibat|manfaat|terjadi|terjadinya|bisa|dapat|harus|bikin|membuat|ada|sebuah|suatu|proses)\b/g, " ").replace(/\s+/g, " ").trim(); }
    function intent(low) {
      if (/\b(beda|perbedaan|bedanya|membedakan|vs|versus|dibanding)\b/.test(low)) return "beda";
      if (/\b(kenapa|mengapa|alasan|penyebab|sebab|faktor penyebab)\b/.test(low)) return "why";
      if (/\b(bagaimana|gimana|cara|langkah|proses|tahap|tahapan|prosedur)\b/.test(low)) return "how";
      if (/\b(contoh|contohnya|misalnya)\b/.test(low)) return "ex";
      if (/\b(sebutkan|apa saja|jenis|macam|ciri|fungsi|tujuan|dampak|akibat|manfaat|unsur|komponen|bentuk)\b/.test(low)) return "list";
      if (/\b(apa itu|apa yang dimaksud|pengertian|definisi|arti|maksud|apaan)\b/.test(low) || /\badalah\b\s*\??$/.test(low)) return "def";
      return "gen";
    }
    const APPHELP = [
      [/\b(online|room|main bareng|kode room|voice|mic)\b/, "🌐 <b>Main bareng teman</b><br>1. Buka menu <b>Online</b> → <b>Buat room</b>.<br>2. Bagikan <b>kode room</b> ke temanmu.<br>3. Teman masukkan kode itu → <b>Gabung</b>.<br>4. Nyalakan 🎙️ untuk voice call (izinkan mikrofon ya).<br>Kalau gagal masuk, cek internet lalu coba lagi; IPSeru otomatis mencoba ulang. <a href='#/online'>Buka Online →</a>"],
      [/\b(unggah|upload|pdf|file materi)\b/, "📤 <b>Ubah PDF jadi game</b><br>1. Buka menu <b>Unggah</b>.<br>2. Pilih file PDF/Word/PPT/TXT.<br>3. Cek hasilnya; isi kunci kalau ada soal tanpa jawaban.<br>4. Tekan <b>Simpan jadi bab</b>, lalu mainkan! <a href='#/unggah'>Buka Unggah →</a>"],
      [/\b(tka|utbk|simulasi ujian|try ?out)\b/, "📝 <b>Simulasi TKA</b><br>1. Buka menu <b>TKA</b>, pilih kampus & prodi impian.<br>2. Pilih mapel pilihan, lalu mulai (ada timer).<br>3. Lihat skor, predikat, dan bab yang perlu diulang. <a href='#/tka'>Buka Simulasi TKA →</a>"],
      [/\b(saran|lapor|bug|error)\b/, "📮 Kirim lewat <a href='#/saran'>Kotak Saran</a> ya, langsung sampai ke tim IPSeru. Makasih banyak udah bantu! 🙏"],
      [/\b(cara (main|bermain)|main game|mulai main|cara pakai|cara menggunakan|tutorial)\b/, "🎮 <b>Cara main di IPSeru</b><br>1. Buka <b>Beranda</b>, pilih mapel & kelas.<br>2. Ketuk satu bab, baca materinya sebentar.<br>3. Tekan <b>▶️ Main</b>, pilih lawan (bot, 1 HP, atau online).<br>4. Ikuti tutorial singkat, atau buka tab <b>Simulasi</b> buat lihat contohnya.<br>Jawab benar = maju & dapat poin! <a href='#/tutorial'>Buka Pusat Tutorial →</a>"],
    ];
    function defsFor(term) {
      const r = defsFor1(term); if (r.length) return r;
      const ws = String(term).split(/\s+/);
      for (let i = 1; i < ws.length; i++) { const x = defsFor1(ws.slice(i).join(" ")); if (x.length) return x; }
      return [];
    }
    function defsFor1(term) {
      const tq = toks(term); if (!tq.length) return [];
      return search(term, curCh(), 12).filter((h) => h.kind === "istilah" && tq.every((w) => h.tt.has(w) || toks(h.title).some((x) => x.startsWith(w) || w.startsWith(x))));
    }
    function sentencesAbout(hits, term, re) {
      const tq = toks(term), out = [], need = tq.length <= 2 ? tq.length : Math.ceil(tq.length * 2 / 3);
      const has = (xt) => tq.filter((w) => xt.some((x) => x === w || (w.length > 4 && x.startsWith(w)))).length >= need;
      const hs = hits.filter((h) => h.kind !== "soal"), ownOf = (h) => tq.length && has(toks(h.title));
      for (const h of hs.filter(ownOf).concat(hs.filter((h) => !ownOf(h)))) {
        const own = ownOf(h);
        for (const x of sents(h.text)) if ((own || !tq.length || has(toks(x))) && (!re || re.test(norm(x)))) out.push([x, h]);
      }
      return out;
    }
    // "Penyebab: a, b, dan c" -> judul + butir
    function expand(x) {
      const m = x.match(/^([^:]{2,40}):\s*(.+)$/); if (!m) return esc(x);
      const items = []; let depth = 0, cur = "";
      for (const ch of m[2].replace(/\.$/, "")) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && !depth) { items.push(cur); cur = ""; } else cur += ch; }
      items.push(cur); for (let i = 0; i < items.length; i++) items[i] = items[i].trim().replace(/^(dan|serta)\s+/, "");
      if (items.length) { const l = items[items.length - 1], mm = l.match(/^(.*\S)\s+dan\s+([^()]*)$/); if (mm && items.length === 1) items.splice(-1, 1, mm[1], mm[2]); }
      return items.length >= 2 ? `<b>${esc(m[1])}</b>:<br>${items.map((y) => "&nbsp;&nbsp;• " + esc(y)).join("<br>")}` : esc(x);
    }
    const steps = (arr) => arr.length === 1 ? expand(arr[0]) : arr.map((x, i) => `${i + 1}. ${expand(x)}`).join("<br>");
    const srcLinks = (hits) => { const chs = [...new Map(hits.slice(0, 6).map((h) => [h.ch, h])).values()].slice(0, 3); return chs.length ? `<div class="tu-src">Pelajari lagi: ${chs.map((h) => `<a href="#/bab/${h.ch}">${h.icon} ${esc(h.chT)}</a>`).join(" ")}</div>` : ""; };
    function offline(q) {
      let t = q.trim(), low = norm(t); const ch = curCh();
      if (pend && /^[a-e]\.?$/i.test(t)) {
        const k = "abcde".indexOf(t[0].toLowerCase()), p = pend; pend = null;
        return { html: (k === p.a ? pick(["✅ <b>Yes, benar!</b> Mantap 🎉 ", "✅ <b>Tepat sekali!</b> Keren 👏 "]) : `❌ Hampir! Jawaban yang tepat <b>${"ABCDE"[p.a]}. ${esc(p.o[p.a])}</b>. Nggak apa-apa, salah itu bagian dari belajar 😊<br>`) + (p.e ? `<br>💡 <b>Kenapa?</b> ${esc(p.e)}` : "") + `<br><small>Ketik <b>soal lagi</b> buat latihan berikutnya.</small>` };
      }
      if (/^(halo+|hai+|hi+|hello+|hey+|hallo+|p+|selamat (pagi|siang|sore|malam)|assalam\w*|pagi|siang|malam|apa kabar)\b/.test(low.replace(/[\\\/]+/g, "").trim()) && low.length < 40) return { html: pick(["Haii! 👋 Aku <b>Kak Seru</b>, teman belajarmu.", "Halo juga! 😊 Kak Seru di sini."]) + " Mau bahas apa hari ini? Kamu bisa tanya <i>apa itu inflasi?</i>, <i>bedanya norma dan nilai</i>, <i>kenapa terjadi gempa?</i>, minta <i>soal latihan</i>, atau hitung <i>12*7+5</i>." };
      if (/(terima kasih|makasih|thanks|thank you|mksh|tq)\b/.test(low)) return { html: pick(["Sama-sama! Semangat terus belajarnya 💪", "Sip, sama-sama ya! Kalau bingung lagi, panggil aku aja 😄"]) };
      if (/\b(kamu siapa|siapa kamu|kak seru itu)\b/.test(low)) return { html: "Aku <b>Kak Seru</b> 🤖, kakak tutor di IPSeru. Aku bisa jelasin materi step by step, kasih latihan soal, dan bantu hitung. Tanya aja, nggak usah malu 😉" };
      if (/\b(soal|latihan|kuis|tes|uji)\b/.test(low) && t.length < 60) return { html: pick(["Oke, kita latihan ya! 💪<br>", "Siap, ini soalnya 👇<br>"]) + practice(ch) };
      for (const [re, h] of APPHELP) if (re.test(low) && /\b(cara|gimana|bagaimana|dimana|mana|bisa|mau|menu|buka|apa)\b/.test(low)) return { html: h };
      const c = calc(t); if (c) return { html: "Hitung bareng ya 🧮<br>" + c + "<br><small>Ingat urutan: kurung → pangkat/akar → kali/bagi → tambah/kurang.</small>" };
      // pertanyaan lanjutan ("jelasin lagi", "contohnya?", "kenapa begitu?")
      if (lastTopic && (/^(jelasin lagi|jelaskan lagi|lagi|lanjut|terus\??|contohnya\??|kenapa( begitu| bisa)?\??|maksudnya\??|gimana caranya\??)$/.test(low) || topicOf(t).length < 3)) { t = t + " " + lastTopic; low = norm(t); }
      const it = intent(low); let term = topicOf(t);
      if (it === "beda") {
        const pr = term.split(/\s+(?:dan|dengan|atau|sama)\s+/).map((x) => x.trim()).filter(Boolean);
        if (pr.length >= 2) {
          const A = pr[0], B = pr.slice(1).join(" "), dA = defsFor(A)[0], dB = defsFor(B)[0];
          if (dA || dB) {
            lastTopic = A + " " + B; const hits = search(A + " " + B, ch, 8);
            return { html: `${pick(OPEN)}<br><br>⚖️ <b>${esc(dA ? dA.title : A)}</b> vs <b>${esc(dB ? dB.title : B)}</b><br>` +
              `1. <b>${esc(dA ? dA.title : A)}</b>: ${esc(dA ? dA.text : "belum ada definisinya di materi IPSeru.")}<br>` +
              `2. <b>${esc(dB ? dB.title : B)}</b>: ${esc(dB ? dB.text : "belum ada definisinya di materi IPSeru.")}<br><br>` +
              `💡 <b>Cara gampang ingatnya:</b> bandingkan inti tiap pengertian di atas; kata kuncinya beda, jadi fokus ke <i>apa</i> yang dijelaskan masing-masing.<br><br>${pick(CLOSE)}` + srcLinks(hits), hits };
          }
        }
      }
      const hits = search(term && term.length > 2 ? term : t, ch, 10);
      if (!hits.length || hits[0].score < 0.6) return { html: "Hmm, aku belum nemu jawabannya di materi IPSeru 🤔<br>Coba deh:<br>1. Pakai kata kunci yang lebih spesifik (misal nama istilahnya).<br>2. Buka bab yang berkaitan, lalu tanya lagi dari situ.<br>3. Atau ketik <b>soal</b> buat latihan dulu.", hits: [] };
      const relevant = sentencesAbout(hits, term, null).length > 0;
      const defs = defsFor(term), dfn = defs[0] || hits.find((h) => h.kind === "istilah" && h.score > hits[0].score * 0.5 && toks(term).every((w) => toks(h.title).some((x) => x.startsWith(w) || w.startsWith(x))));
      if (!dfn && !relevant) return { html: `Hmm, soal <b>${esc(term || t)}</b> belum ada di materi IPSeru yang aku punya 🤔<br>Coba deh:<br>1. Pakai kata kunci lain (misal nama istilahnya).<br>2. Buka bab yang paling dekat, lalu tanya dari sana.${hits.length ? `<br>3. Mungkin ini membantu: ${srcLinks(hits).replace(/<\/?div[^>]*>/g, "").replace("Pelajari lagi: ", "")}` : ""}`, hits: [] };
      if (dfn) lastTopic = dfn.title; else lastTopic = term || lastTopic;
      const topicT = dfn ? dfn.title : term;
      let body = "";
      if (it === "why" || it === "how" || it === "ex" || it === "list") {
        const RE = { why: /\b(karena|sebab|akibat|faktor|penyebab|sehingga|disebabkan|dipengaruhi|agar|supaya|tujuan)\b/, how: /\b(dengan|melalui|cara|langkah|tahap|kemudian|lalu|pertama|kedua|proses|dilakukan)\b/, ex: /\b(contoh|misalnya|misal|seperti|antara lain)\b/, list: /[,;:]|\b(meliputi|terdiri|antara lain|yaitu|yakni|jenis|macam|ciri|fungsi)\b/ }[it];
        let ss = sentencesAbout(hits, topicT, RE); if (!ss.length) ss = sentencesAbout(hits, topicT, null);
        const uniq = [...new Map(ss.map((x) => [x[0], x])).values()].slice(0, 4).map((x) => x[0]);
        const head = { why: `🤔 <b>Kenapa ${esc(topicT)}?</b> Ini alasannya:`, how: `🛠️ <b>Gimana ${esc(topicT)}?</b> Urutannya begini:`, ex: `🌟 <b>Contoh ${esc(topicT)}</b>:`, list: `📋 <b>Poin-poin ${esc(topicT)}</b>:` }[it];
        if (it === "ex") { const exs = hits.filter((h) => h.ex && toks(topicT).every((w) => toks(h.title + " " + h.ex).some((x) => x.startsWith(w)))).map((h) => h.ex); if (exs.length) uniq.unshift(...exs.slice(0, 2)); }
        if (uniq.length) body = `${head}<br>${steps([...new Set(uniq)].slice(0, 4))}`;
        if (dfn && it !== "list") body = `📖 Singkatnya, <b>${esc(dfn.title)}</b> adalah ${esc(String(dfn.text).replace(/^[A-Z]/, (m) => m.toLowerCase()))}<br><br>` + body;
      }
      if (!body) {
        const mat = sentencesAbout(hits, topicT, null).map((x) => x[0]);
        const uniq = [...new Set(mat)].filter((x) => !dfn || x !== dfn.text).slice(0, 3);
        if (dfn) body = `📖 <b>${esc(dfn.title)}</b> itu ${esc(String(dfn.text).replace(/^[A-Z]/, (m) => m.toLowerCase()))}`;
        if (uniq.length) body += (body ? "<br><br>🔎 <b>Biar makin paham, step by step:</b><br>" : "") + steps(uniq);
        const exc = hits.find((h) => h.ex && toks(topicT).every((w) => toks(h.title + " " + h.ex).some((x) => x.startsWith(w))));
        const ex = (exc && exc.ex) || sentencesAbout(hits, topicT, /\b(contoh|misalnya|seperti)\b/).map((x) => x[0]).find((x) => !uniq.includes(x));
        if (ex) body += `<br><br>🌟 <b>Contohnya:</b> ${esc(ex)}`;
        if (!body) { const top = hits.find((h) => h.kind !== "soal") || hits[0]; body = `💡 <b>${esc(top.title)}</b><br>${steps(sents(top.text).slice(0, 4))}`; }
      }
      return { html: `${pick(OPEN)}<br><br>${body}<br><br>${pick(CLOSE)}` + srcLinks(hits), hits };
    }

    /* ---------------- Mode AI Dual-Engine (Gemini / AI Gratis + Live Web Search) ---------------- */
    let aiState = null; // { configured, provider, geminiConfigured, webSearch, ts }
    async function aiStatus(force) {
      if (!navigator.onLine) return { configured: false, provider: "offline", offline: true };
      if (!force && aiState && Date.now() - aiState.ts < 30000) return aiState;
      try {
        const r = await fetch("api/ai-status", { cache: "no-store" });
        const j = await r.json();
        const ok = !!(r.ok && j && j.chat);
        aiState = {
          configured: ok,
          provider: ok ? (j.provider || (j.geminiConfigured ? "gemini" : "free")) : "offline",
          geminiConfigured: !!(j && j.geminiConfigured),
          webSearch: !!(j && j.webSearch),
          ts: Date.now(),
        };
      } catch {
        aiState = { configured: false, provider: "offline", ts: Date.now(), unreachable: true };
      }
      return aiState;
    }

    const isSafeUrl = (u) => {
      try { const p = new URL(String(u || "")); return p.protocol === "http:" || p.protocol === "https:"; }
      catch { return false; }
    };
    const hostLabel = (u) => {
      try { return new URL(u).hostname.replace(/^www\./, ""); }
      catch { return "Sumber"; }
    };

    async function readSSE(res, onData) {
      const rd = res.body.getReader(), dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith("data:")) continue;
          const d = line.slice(5).trim(); if (!d || d === "[DONE]") continue;
          let o; try { o = JSON.parse(d); } catch { continue; } onData(o);
        }
      }
    }

    function extractRetry(res, txt) {
      const hdr = res && res.headers && Number(res.headers.get("retry-after"));
      if (Number.isFinite(hdr) && hdr > 0) return Math.min(90, Math.max(3, Math.ceil(hdr)));
      const rm = String(txt || "").match(/retry after\s+(\d+)\s*s/i) || String(txt || "").match(/wait\s+(\d+)\s*seconds/i);
      if (rm) return Math.min(90, Math.max(3, Number(rm[1])));
      return 0;
    }

    async function tryClientFreeAI(promptMessages, onChunk) {
      let retryAfter = 0;
      // Jalur 1 (IP pengguna): OpenAI-compatible non-streaming (lebih cepat & tidak hang)
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 20000);
        const r = await fetch("https://text.pollinations.ai/openai/chat/completions", {
          method: "POST",
          signal: ctl.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "openai-fast",
            messages: promptMessages,
            stream: false,
            private: true,
          }),
        });
        clearTimeout(to);
        if (r.ok) {
          const ctype = String(r.headers.get("content-type") || "");
          let text = "";
          if (/json/i.test(ctype)) {
            const j = await r.json().catch(() => null);
            text = String((j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").trim();
          } else {
            text = String(await r.text().catch(() => "")).trim();
          }
          if (text) { onChunk(text); return { ok: true, text }; }
        } else if (r.status === 402 || r.status === 429 || r.status === 503) {
          const txt = await r.text().catch(() => "");
          retryAfter = extractRetry(r, txt) || 18;
        }
      } catch {}

      // Jalur 2 (IP pengguna): Classic GET API (kuota terpisah ~10 dtk!)
      try {
        const sys = promptMessages.find((m) => m.role === "system");
        const tail = promptMessages.filter((m) => m.role !== "system").slice(-4);
        const compact = [
          sys ? String(sys.content || "").slice(0, 700) : "",
          ...tail.map((m) => `${m.role === "user" ? "Siswa" : "Kak Seru"}: ${String(m.content || "").slice(0, 850)}`),
          "Balas langsung sebagai Kak Seru dalam bahasa Indonesia yang hangat, ramah, jelas, dan akurat:",
        ].filter(Boolean).join("\n\n").slice(0, 2400);
        const ctl2 = new AbortController();
        const to2 = setTimeout(() => ctl2.abort(), 18000);
        const r2 = await fetch(`https://text.pollinations.ai/${encodeURIComponent(compact)}?model=openai-fast&private=true`, {
          method: "GET",
          signal: ctl2.signal,
        });
        clearTimeout(to2);
        if (r2.ok) {
          const text2 = String(await r2.text().catch(() => "")).trim();
          if (text2 && !/^\{.*"error"/i.test(text2)) {
            onChunk(text2);
            return { ok: true, text: text2 };
          }
        } else if (r2.status === 402 || r2.status === 429 || r2.status === 503) {
          const txt2 = await r2.text().catch(() => "");
          const ra2 = extractRetry(r2, txt2);
          if (ra2 > 0) retryAfter = retryAfter ? Math.min(retryAfter, ra2) : ra2;
        }
      } catch {}

      return { ok: false, retryAfter };
    }

    function buildWebFallbackHtml(q, webResults, sources, retryAfter) {
      const wait = Math.max(0, Math.min(90, Number(retryAfter) || 0));
      const waitMsg = wait > 0
        ? `Jalur AI gratis sedang jeda singkat (~${wait} dtk). `
        : `Jalur AI gratis sedang sibuk sebentar. `;
      const retryBtn = `<button type="button" class="tu-retry" data-tu-retry="${esc(q)}" data-wait="${wait}">🔄 Coba jawab ulang pakai AI</button>`;

      // Jika pertanyaan berupa sapaan / hitung / bantuan menu, balas langsung dengan ramah
      const low = norm(q).replace(/[\\\/]+/g, "").trim();
      if (/^(halo+|hai+|hi+|hello+|hey+|hallo+|p+|selamat (pagi|siang|sore|malam)|assalam\w*|pagi|siang|malam|apa kabar)\b/.test(low) && low.length < 40) {
        return { html: offline(q).html, raw: "Hai! Aku Kak Seru, siap bantu kamu belajar." };
      }
      if (/(terima kasih|makasih|thanks|thank you|mksh|tq)\b/.test(low) && low.length < 50) {
        return { html: offline(q).html, raw: "Sama-sama! Semangat terus belajarnya." };
      }
      if (/\b(kamu siapa|siapa kamu|kak seru itu)\b/.test(low)) {
        return { html: offline(q).html, raw: "Aku Kak Seru, teman belajarmu di IPSeru." };
      }
      const c = calc(q);
      if (c) return { html: offline(q).html, raw: q };

      // Cari juga di materi IPSeru lokal
      const localHits = search(q, curCh(), 3).filter((h) => h.score >= 2.2);
      const validWeb = (Array.isArray(webResults) ? webResults : []).filter((w) => w && isSafeUrl(w.url));

      if (validWeb.length) {
        const top = validWeb.find((w) => w.snippet && w.snippet.length > 40 && w.snippet !== w.source);
        const lead = top
          ? `<div style="margin-bottom:8px">Siap! Ini inti info terbarunya yang aku temukan dari <b>${esc(top.source || hostLabel(top.url))}</b> 👇<br><div style="margin-top:4px;line-height:1.5">${esc(String(top.snippet).slice(0, 380))}${String(top.snippet).length > 380 ? "…" : ""}</div></div>`
          : `Aku langsung carikan info terbarunya dari web buat kamu ya 🔎`;
        const cards = validWeb.slice(0, 4).map((w) => `<a class="tu-web-card" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">
          <b>${esc(w.title)}</b>
          <span>${esc(w.source || hostLabel(w.url))}</span>
          ${w.snippet && w.snippet !== `${w.source}` && w !== top ? `<p>${esc(String(w.snippet).slice(0, 200))}${String(w.snippet).length > 200 ? "…" : ""}</p>` : ""}
        </a>`).join("");
        const localBlock = localHits.length ? srcLinks(localHits) : "";
        return {
          html: `${lead}<div class="tu-web-list">${cards}</div>${localBlock}<div class="tu-soft-note">💡 <span>${esc(waitMsg)}Tekan tombol di bawah kalau mau penjelasan gaya ngobrol dari AI.</span> ${retryBtn}</div>`,
          raw: top ? String(top.snippet).slice(0, 360) : "",
          softFallback: true,
        };
      }

      if (localHits.length) {
        return {
          html: offline(q).html + `<div class="tu-soft-note">💡 <span>${esc(waitMsg)}Sementara itu, jawaban di atas diambil langsung dari materi IPSeru.</span> ${retryBtn}</div>`,
          raw: "",
          softFallback: true,
        };
      }

      return {
        html: `Hai! ${esc(waitMsg)}Sementara itu, kamu bisa ketik <b>soal</b> untuk latihan, hitung angka (misal <code>12*7+5</code>), atau tunggu beberapa detik lalu tekan tombol di bawah ya 😊<div class="tu-soft-note">${retryBtn}</div>`,
        raw: "",
        softFallback: true,
      };
    }

    async function askAI(msgs, q, chatMode, onChunk) {
      const ch = curCh();
      const hits = search(q, ch, 5).filter((h) => h.score >= (ch ? 1.2 : 2.6));
      const ctx = hits.map((h) => `[${h.sub} · ${h.chT} · ${h.kind}] ${h.title}: ${h.text}`).join("\n");
      const turns = msgs.slice(-14).map((m) => ({
        role: m.r === "u" ? "user" : "assistant",
        content: String(m.raw || m.t || "").slice(0, 3500),
      }));

      let acc = "";
      let sources = [];
      let webResults = [];
      let streamErr = "";
      let needClient = null;
      let provider = "free";
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 75000);
      try {
        const r = await fetch("api/chat", {
          method: "POST",
          signal: ctl.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: turns, context: ctx, mode: chatMode }),
        });
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error || `Gagal menghubungi Kak Seru (${r.status}).`);
        }
        await readSSE(r, (o) => {
          if (o.t) {
            acc += o.t;
            onChunk(acc);
          }
          if (Array.isArray(o.sources)) sources = o.sources.filter((s) => s && isSafeUrl(s.url));
          if (Array.isArray(o.webResults)) webResults = o.webResults.filter((s) => s && isSafeUrl(s.url));
          if (o.provider) provider = o.provider;
          if (o.needClientAI && Array.isArray(o.promptMessages)) needClient = o;
          if (o.error) streamErr = o.error;
        });

        // Jalur alternatif IP pengguna sendiri jika server kena jeda kuota gratis
        if (!acc.trim() && needClient) {
          const clientRes = await tryClientFreeAI(needClient.promptMessages, onChunk);
          if (clientRes.ok) {
            return { text: clientRes.text, sources, provider: "free" };
          }
          const fb = buildWebFallbackHtml(
            q,
            needClient.webResults || webResults,
            needClient.sources || sources,
            Math.max(Number(needClient.retryAfter) || 0, Number(clientRes.retryAfter) || 0)
          );
          return { html: fb.html, raw: fb.raw, provider: "web-fallback" };
        }

        if (streamErr && !acc) throw new Error(streamErr);
        if (!acc.trim()) {
          const fb = buildWebFallbackHtml(q, webResults, sources, 0);
          return { html: fb.html, raw: fb.raw, provider: "web-fallback" };
        }
        return { text: acc, sources, warn: streamErr, provider };
      } catch (e) {
        if (e && e.name === "AbortError") {
          const fb = buildWebFallbackHtml(q, webResults, sources, 15);
          return { html: fb.html, raw: fb.raw, provider: "web-fallback" };
        }
        throw e;
      } finally {
        clearTimeout(to);
      }
    }

    const md = (s) => esc(s)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<i>$2</i>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/^#{1,4}\s*(.+)$/gm, "<b>$1</b>")
      .replace(/^\s*[-*]\s+/gm, "• ")
      .replace(/\n/g, "<br>");

    function renderSources(sources) {
      if (!Array.isArray(sources) || !sources.length) return "";
      const items = sources.filter((s) => s && isSafeUrl(s.url)).slice(0, 5);
      if (!items.length) return "";
      return `<div class="tu-src tu-web"><span>🔎 Sumber:</span> ${items
        .map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || hostLabel(s.url))}</a>`)
        .join(" ")}</div>`;
    }

    /* ---------------- UI chat ---------------- */
    let hist = store.get(HIST) || [];
    let open = false;
    let mode = store.get("ipseru-tutor-mode") || "helium"; // "helium" | "lite" | "offline"
    if (mode === "auto") mode = "helium";
    const fab = document.createElement("button");
    fab.className = "tu-fab"; fab.title = "Tanya Kak Seru"; fab.setAttribute("aria-label", "Buka tutor Kak Seru"); fab.innerHTML = "🤖<span>Kak Seru</span>";
    const pan = document.createElement("section"); pan.className = "tu-pan"; pan.hidden = true; pan.setAttribute("aria-label", "Tutor Kak Seru");
    document.body.append(fab, pan);
    fab.onclick = () => toggle(true);
    function toggle(v) { open = v; pan.hidden = !v; fab.hidden = v; if (v) { render(); setTimeout(() => { const i = pan.querySelector("textarea"); i && i.focus(); }, 50); } }

    async function render() {
      const ch = curCh(), c = ch && U.ch(ch);
      const st = await aiStatus(false);
      const useOffline = mode === "offline" || st.offline || !st.configured;
      const modeLabel = useOffline
        ? "Tutor bawaan · offline"
        : st.provider === "gemini"
          ? (mode === "lite" ? "Gemini Cepat · belajar & ngobrol" : "Gemini + Google Search · akurat & hangat")
          : (mode === "lite" ? "AI Gratis Cepat · belajar & ngobrol" : "AI Gratis + Web Search · real-time & hangat");

      const intro = `Halo! Aku <b>Kak Seru</b> 👋 Aku siap ngobrol dan bantu kamu belajar apa saja — materi SMA, PR, tips belajar, sampai info & berita terbaru.${useOffline ? "<br><small>Saat ini mode offline aktif (mencari dari materi IPSeru).</small>" : ""}`;

      pan.innerHTML = `<header>
          <div><b>🤖 Kak Seru</b><small>${esc(modeLabel)}</small></div>
          <div class="tu-hd">
            <button data-tu="clr" title="Hapus percakapan">🗑️</button>
            <button data-tu="x" title="Tutup">✕</button>
          </div>
        </header>
        <div class="tu-modes" role="tablist" aria-label="Mode Kak Seru">
          <button data-m="helium" class="${mode === "helium" ? "on" : ""}" title="Jawaban lengkap dengan pencarian web real-time">🌐 Lengkap + Cari</button>
          <button data-m="lite" class="${mode === "lite" ? "on" : ""}" title="Jawaban cepat untuk diskusi & materi">⚡ Cepat</button>
          <button data-m="offline" class="${mode === "offline" ? "on" : ""}" title="Cari langsung di materi IPSeru tanpa internet">📚 Offline</button>
        </div>
        ${c ? `<div class="tu-ctx">Sedang di bab <b>${c.icon} ${esc(c.title)}</b>: Kak Seru siap bantu jelasin bab ini atau tanya hal lain juga boleh!</div>` : ""}
        <div class="tu-log" id="tu-log">${hist.length ? hist.map((m) => `<div class="tu-m ${m.r}${m.err ? " tu-err" : ""}">${m.r === "u" ? esc(m.t) : m.t}</div>`).join("") : `<div class="tu-m b">${intro}</div>`}</div>
        <div class="tu-chips">${(c ? [`Ringkas bab ${c.title}`, "Soal latihan", "Istilah penting bab ini"] : ["Jelasin inflasi pakai contoh", "Tips fokus belajar malam", "Berita ekonomi Indonesia terbaru", "Soal latihan"]).map((x) => `<button data-q="${esc(x)}">${esc(x)}</button>`).join("")}</div>
        <form class="tu-in"><textarea rows="1" maxlength="1200" placeholder="Tanya apa saja ke Kak Seru…"></textarea><button class="btn" type="submit" aria-label="Kirim">➤</button></form>
        <a class="tu-sar" href="#/saran">📮 Kirim saran / laporkan bug</a>`;

      const log = pan.querySelector("#tu-log"); log.scrollTop = log.scrollHeight;
      pan.querySelector('[data-tu="x"]').onclick = () => toggle(false);
      pan.querySelector('[data-tu="clr"]').onclick = () => { hist = []; pend = null; store.set(HIST, hist); render(); };
      pan.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => {
        mode = b.dataset.m;
        store.set("ipseru-tutor-mode", mode);
        render();
      }));
      pan.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => ask(b.dataset.q)));
      pan.querySelectorAll("[data-tu-retry]").forEach((b) => {
        b.onclick = () => ask(b.dataset.tuRetry);
      });
      pan.querySelector('[href="#/saran"]').onclick = () => toggle(false);
      const ta = pan.querySelector("textarea"), f = pan.querySelector("form");
      ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); f.requestSubmit ? f.requestSubmit() : f.onsubmit(e); } };
      f.onsubmit = (e) => { e.preventDefault(); const v = ta.value.trim(); if (v) ask(v); };
    }

    let busy = false;
    async function ask(q) {
      if (busy) return; busy = true;
      const ch = curCh(), c = ch && U.ch(ch);
      if (q === "Istilah penting bab ini" && c) {
        hist.push({ r: "u", t: q }, { r: "b", t: `📖 <b>Istilah penting ${esc(c.title)}</b><br>` + (c.terms || []).slice(0, 12).map((t) => { const [a, b] = Array.isArray(t) ? t : String(t).split(" = "); return `• <b>${esc(a)}</b>: ${esc(b)}`; }).join("<br>") });
        store.set(HIST, hist.slice(-40)); busy = false; return render();
      }
      if (/^Ringkas bab /.test(q) && c) {
        hist.push({ r: "u", t: q }, { r: "b", t: `📚 <b>Ringkasan ${esc(c.title)}</b><br>` + (c.cards || []).map((k) => `• <b>${esc(k.t)}</b>: ${esc(String(k.b).split(/\.\s/)[0].replace(/\.?$/, "."))}`).join("<br>") + `<div class="tu-src"><a href="#/bab/${c.id}">Buka materi lengkap →</a></div>` });
        store.set(HIST, hist.slice(-40)); busy = false; return render();
      }

      hist.push({ r: "u", t: q });
      render();
      const log = () => pan.querySelector("#tu-log");
      const typing = document.createElement("div");
      typing.className = "tu-m b tu-typing";
      typing.textContent = mode === "helium" ? "Kak Seru sedang berpikir & mencari info terbaru…" : "Kak Seru sedang menulis…";
      if (log()) { log().appendChild(typing); log().scrollTop = 1e9; }

      const lowQ = norm(q).replace(/[\\\/]+/g, "").trim();
      const isInstantLocal =
        (pend && /^[a-e]\.?$/i.test(q.trim())) ||
        /^soal( lagi)?$|^soal latihan$/i.test(q.trim()) ||
        (/^(halo+|hai+|hi+|hello+|hey+|hallo+|p+|selamat (pagi|siang|sore|malam)|assalam\w*|pagi|siang|malam|apa kabar)\b/.test(lowQ) && lowQ.length < 35) ||
        (/(terima kasih|makasih|thanks|thank you|mksh|tq)\b/.test(lowQ) && lowQ.length < 40) ||
        /\b(kamu siapa|siapa kamu|kak seru itu)\b/.test(lowQ) ||
        Boolean(calc(q));
      const useOffline = mode === "offline" || !navigator.onLine || isInstantLocal;
      let out;

      if (useOffline) {
        const resOff = offline(q);
        out = { t: resOff.html, raw: isInstantLocal ? String(q) : "" };
      } else {
        try {
          const chatHist = hist.filter((m) => (m.r === "u" || m.raw) && !m.err);
          const res = await askAI(chatHist, q, mode === "lite" ? "lite" : "helium", (acc) => {
            typing.classList.remove("tu-typing");
            typing.innerHTML = md(acc) + '<span class="tu-caret">▍</span>';
            const l = log();
            if (l && l.scrollHeight - l.scrollTop - l.clientHeight < 160) l.scrollTop = 1e9;
          });
          if (res.html) {
            out = { t: res.html, raw: res.raw || "" };
          } else {
            out = {
              t: md(res.text) + renderSources(res.sources) + (res.warn ? `<div class="tu-warn">${esc(res.warn)}</div>` : ""),
              raw: res.text,
            };
          }
        } catch (err) {
          out = {
            t: `⚠️ ${esc((err && err.message) || "Gagal menghubungi Kak Seru.")}<br><small>Kamu bisa coba lagi, atau pindah ke tab <b>📚 Offline</b> untuk mencari langsung di materi IPSeru.</small>`,
            err: true,
          };
        }
      }

      hist.push({ r: "b", ...out });
      store.set(HIST, hist.slice(-40));
      busy = false;
      render();
    }

    window.addEventListener("hashchange", () => { if (open) toggle(false); document.body.classList.toggle("tu-hide", /^#\/(tka\/ujian|main|play|online\/game)/.test(location.hash)); });
    window.Tutor = { open: (q) => { toggle(true); if (q) ask(q); }, search, offline };

    /* ---------------- 📮 Kotak saran ---------------- */
    const CFG = () => window.IPSERU_CFG || {};
    const saranText = (it) => `📮 Saran IPSeru! (${it.jenis})\nDari: ${it.nama || "Anonim"}${it.kontak ? " · " + it.kontak : ""}\n\n${it.pesan}\n\nHalaman: ${it.hal || "-"} · ${it.ua || ""}`;
    async function viaProxy(item) {
      const r = await fetch(PX() + "/saran", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(item) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || "gagal");
    }
    async function viaEmail(item) {
      const r = await fetch("https://formsubmit.co/ajax/" + encodeURIComponent(CFG().email), {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ _subject: "📮 Saran IPSeru: " + item.jenis + " dari " + (item.nama || "Anonim"), _template: "table", _captcha: "false", Nama: item.nama || "Anonim", Kontak: item.kontak || "-", Jenis: item.jenis, Pesan: item.pesan, Halaman: item.hal || "-", Perangkat: item.ua || "-", Waktu: new Date(item.t || Date.now()).toLocaleString("id-ID") })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || String(j.success) !== "true") throw new Error(/activat/i.test(j.message || "") ? "activate" : "gagal");
    }
    async function sendSaran(item) {
      let err = new Error("not_configured");
      if (PX()) { try { return await viaProxy(item); } catch (e) { err = e; if (e.message === "empty") throw e; } }
      if (CFG().email) { try { return await viaEmail(item); } catch (e) { err = e; } }
      throw err;
    }
    const waUrl = (it) => "https://wa.me/" + String(CFG().wa).replace(/\D/g, "") + "?text=" + encodeURIComponent(saranText(it));
    function openWA(it) { const u = waUrl(it); if (location.protocol === "file:") location.href = u; else { const w = window.open(u, "_blank"); if (w) { try { w.opener = null; } catch (e) {} } else location.href = u; } }
    const RATE = "ipseru-saran-rate";
    function rateOk() { const now = Date.now(), a = (store.get(RATE) || []).filter((x) => now - x < 3600e3); if (a.length >= 5) return false; a.push(now); store.set(RATE, a); return true; }
    async function flush() {
      const q = store.get(SQ) || []; if (!q.length || !(PX() || CFG().email) || !navigator.onLine) return;
      let sent = 0;
      for (const it of q) { try { await sendSaran(it); sent++; } catch { break; } }
      store.set(SQ, q.slice(sent));
      if (sent) toast(`📮 ${sent} saran tersimpan berhasil terkirim. Terima kasih!`);
    }
    setTimeout(flush, 4000); window.addEventListener("online", () => setTimeout(flush, 1500));
    route(/^\/saran$/, () => {
      const nm = (A.Profile && A.Profile.d && A.Profile.d.name) || "";
      const q = store.get(SQ) || [];
      app.innerHTML = `<section class="tka-hero"><small>Kotak saran</small><h1>📮 Kirim Saran ke Tim IPSeru</h1><p>Saran, laporan bug, soal yang keliru, atau ide materi baru: semuanya langsung dikirim ke tim IPSeru. Bisa juga lewat WhatsApp.</p></section>
      <section class="tka-card"><form id="sr-f">
        <div class="tka-2"><label class="tka-f"><span>Nama (opsional)</span><input id="sr-n" maxlength="60" value="${esc(nm)}" placeholder="Anonim"></label>
        <label class="tka-f"><span>Kontak untuk dibalas (opsional)</span><input id="sr-k" maxlength="80" placeholder="No. WA / email"></label></div>
        <div class="tka-f"><span>Jenis</span><div class="seg" id="sr-j">${["Saran", "Bug / error", "Soal keliru", "Materi baru", "Lainnya"].map((x, i) => `<button type="button" data-j="${x}" class="${i ? "" : "on"}">${x}</button>`).join("")}</div></div>
        <label class="tka-f"><span>Pesan</span><textarea id="sr-p" rows="6" maxlength="1500" placeholder="Tulis saranmu. Untuk bug/soal keliru, sebutkan bab, game, dan langkah kejadiannya."></textarea></label>
        <p class="muted small">Pesan dikirim bersama nama halaman dan jenis perangkat (tanpa data pribadi lain). Maksimal 5 pesan per jam.</p>
        <div class="sr-acts"><button class="btn big" id="sr-go" type="submit">📨 Kirim saran</button>
        ${CFG().wa ? `<button class="btn big ghost sr-wa" id="sr-wa" type="button">💬 Kirim lewat WhatsApp</button>` : ""}</div></form>
        ${q.length ? `<p class="tka-note" style="padding:10px;border-radius:12px;margin-top:12px">⏳ ${q.length} saran masih menunggu dikirim dan akan terkirim otomatis.</p>` : ""}</section>`;
      let jenis = "Saran";
      app.querySelectorAll("[data-j]").forEach((b) => (b.onclick = () => { jenis = b.dataset.j; app.querySelectorAll("[data-j]").forEach((x) => x.classList.toggle("on", x === b)); }));
      const form = () => ({ nama: app.querySelector("#sr-n").value.trim(), kontak: app.querySelector("#sr-k").value.trim(), jenis, pesan: app.querySelector("#sr-p").value.trim(), hal: sessionStorage.getItem("ipseru-lasthash") || location.hash, ua: (navigator.userAgent.match(/\(([^)]+)\)/) || [])[1] || "", t: Date.now() });
      const wb = app.querySelector("#sr-wa");
      if (wb) wb.onclick = () => { const it = form(); if (it.pesan.length < 5) return toast("Tulis pesan minimal 5 huruf ya."); openWA(it); };
      app.querySelector("#sr-f").onsubmit = async (e) => {
        e.preventDefault();
        const pesan = app.querySelector("#sr-p").value.trim();
        if (pesan.length < 5) return toast("Tulis pesan minimal 5 huruf ya.");
        const it = { nama: app.querySelector("#sr-n").value.trim(), kontak: app.querySelector("#sr-k").value.trim(), jenis, pesan, hal: (document.referrer ? "" : "") + (sessionStorage.getItem("ipseru-lasthash") || location.hash), ua: (navigator.userAgent.match(/\(([^)]+)\)/) || [])[1] || "", t: Date.now() };
        if (!rateOk()) return toast("⏳ Maksimal 5 saran per jam. Coba lagi nanti, atau kirim lewat WhatsApp.");
        const b = app.querySelector("#sr-go"); b.disabled = true; b.textContent = "Mengirim…";
        try { await sendSaran(it); toast("✅ Terkirim! Terima kasih atas saranmu 🙏"); A.confetti && A.confetti(); app.querySelector("#sr-p").value = ""; }
        catch (er) {
          if (er.message === "empty") toast("Pesan terlalu pendek.");
          else { const qq = store.get(SQ) || []; qq.push(it); store.set(SQ, qq.slice(-30)); toast(er.message === "busy" ? "⏳ Terlalu banyak saran dalam 1 jam. Saranmu disimpan dan dikirim nanti." : "💾 Saran disimpan di perangkat dan dikirim otomatis nanti. Mau sekarang? Tekan 💬 Kirim lewat WhatsApp."); }
        }
        b.disabled = false; b.textContent = "📨 Kirim saran";
      };
    });
    window.addEventListener("hashchange", (e) => { const o = (e.oldURL || "").split("#")[1]; if (o && !/^\/saran/.test(o)) sessionStorage.setItem("ipseru-lasthash", "#" + o); });
  });
})();
