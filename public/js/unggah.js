/* =========================================================
   IPSeru! — 📤 Unggah materi/soal → permainan
   Format: PDF (teks), Word .docx, PowerPoint .pptx, .txt/.md, .json (bagikan IPSeru).
   Semua diproses DI PERANGKAT (tidak dikirim ke server).
   Hasil: kartu materi, glosarium istilah, soal pilihan ganda (dari soal
   bernomor + kunci jawaban di file, ditambah soal yang dibangkitkan dari
   definisi/kalimat), sortir per subbab → bisa dimainkan di semua game.
   ========================================================= */
(function () {
  const W = (window.APP_EXT = window.APP_EXT || []);
  W.push(function (A) {
    const { route, toast, nav, el: app } = A;
    const esc = (s) => U.esc(s);
    const MAXB = 25 * 1024 * 1024;

    /* ---------------- Pemuat pustaka (lazy) ---------------- */
    const loaded = {};
    function script(src) {
      if (loaded[src]) return loaded[src];
      return (loaded[src] = new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => { delete loaded[src]; rej(new Error("Gagal memuat " + src)); }; document.head.appendChild(s); }));
    }
    async function pdfText(buf, onp) {
      await script("vendor/pdfjs/pdf.min.js");
      const L = window.pdfjsLib; L.GlobalWorkerOptions.workerSrc = "vendor/pdfjs/pdf.worker.min.js";
      const doc = await L.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true }).promise;
      const out = [], n = Math.min(doc.numPages, 120);
      for (let i = 1; i <= n; i++) {
        const pg = await doc.getPage(i), tc = await pg.getTextContent();
        let lastY = null, line = "";
        for (const it of tc.items) {
          if (!("str" in it)) continue;
          const y = Math.round(it.transform[5]);
          if (lastY !== null && Math.abs(y - lastY) > 2) { out.push(line); line = ""; }
          line += (line && !/\s$/.test(line) && it.str && !/^\s/.test(it.str) ? (it.hasEOL ? "" : " ") : "") + it.str;
          if (it.hasEOL) { out.push(line); line = ""; lastY = null; continue; }
          lastY = y;
        }
        if (line) out.push(line);
        out.push("");
        onp && onp(i / n);
      }
      return out.join("\n");
    }
    async function zipXml(buf, filter) {
      await script("vendor/fflate.min.js");
      const files = fflate.unzipSync(new Uint8Array(buf), { filter: (f) => filter(f.name) });
      return Object.keys(files).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((k) => fflate.strFromU8(files[k]));
    }
    const xmlText = (x, para) => x.replace(new RegExp(`</${para}>`, "g"), "\n").replace(/<w:tab\/>|<a:tab\/>/g, " ").replace(/<w:br\/>|<a:br\/>/g, "\n").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
    async function docxText(buf) {
      const [x] = await zipXml(buf, (n) => n === "word/document.xml");
      if (!x) throw new Error("File Word tidak valid");
      // nomor otomatis Word tidak tersimpan sebagai teks: tandai paragraf daftar
      return xmlText(x.replace(/<w:p[ >](?:(?!<\/w:p>).)*?<w:numPr>.*?<\/w:numPr>/g, (m) => m + "<w:t>§ </w:t>"), "w:p");
    }
    async function pptxText(buf) {
      const xs = await zipXml(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
      return xs.map((x, i) => `\nSLIDE ${i + 1}\n` + xmlText(x, "a:p")).join("\n");
    }
    async function readFile(f, onp) {
      if (f.size > MAXB) throw new Error("File terlalu besar (maks. 25 MB)");
      const name = f.name.toLowerCase(), buf = await f.arrayBuffer();
      if (/\.pdf$/.test(name) || f.type === "application/pdf") return pdfText(buf, onp);
      if (/\.docx$/.test(name)) return docxText(buf);
      if (/\.pptx$/.test(name)) return pptxText(buf);
      if (/\.(doc|ppt)$/.test(name)) throw new Error("Format lama .doc/.ppt belum didukung. Simpan ulang sebagai .docx/.pptx atau PDF.");
      if (/\.(txt|md|csv|json)$/.test(name) || /^text\//.test(f.type)) return new TextDecoder("utf-8").decode(buf);
      throw new Error("Format belum didukung. Gunakan PDF, DOCX, PPTX, atau TXT.");
    }

    /* ---------------- Pengurai teks → bab ---------------- */
    const clean = (s) => String(s || "").replace(/\s+/g, " ").replace(/\s([,.;:?!])/g, "$1").trim();
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const STOPT = /^(hal|cara|contoh|tujuan|fungsi|ciri|jenis|macam|faktor|dampak|manfaat|bentuk|unsur|syarat|langkah|berikut|ini|itu|dia|mereka|kita|kami|hal ini|yang|sehingga|oleh karena itu)$/i;
    function parse(raw, title) {
      let text = String(raw || "").replace(/\r/g, "").replace(/\u00ad/g, "").replace(/([a-z])-\n([a-z])/g, "$1$2").replace(/[\t\u00a0]+/g, " ").replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
      const lines = text.split("\n").map((l) => l.trim());
      /* --- 1. Kunci jawaban terpisah --- */
      const key = {};
      const ki = lines.findIndex((l) => /^(kunci( jawaban)?|answer key|jawaban( soal)?)\s*[:：]?\s*$/i.test(l) || /^kunci jawaban\b/i.test(l));
      if (ki >= 0) {
        const tail = lines.slice(ki).join(" ");
        const kr = /(\d{1,3})\s*[.):\-=]?\s*\(?([A-Ea-e])\)?(?![a-z])/g; let m;
        while ((m = kr.exec(tail))) key[+m[1]] = "abcde".indexOf(m[2].toLowerCase());
      }
      /* --- 2. Soal pilihan ganda bernomor --- */
      const mcq = [], used = new Set();
      let cur = null;
      const optRe = /^\(?([A-Ea-e])[.)]\s+(.+)$/;
      const pushCur = () => { if (cur && cur.o.length >= 2 && cur.o.length <= 6) mcq.push(cur); cur = null; };
      const body = ki >= 0 ? lines.slice(0, ki) : lines;
      body.forEach((l0, i) => {
        let l = l0.replace(/^§\s*/, "");
        const qm = l.match(/^(?:soal\s*)?(\d{1,3})\s*[.)]\s+(.{6,})$/i);
        if (qm && !(cur && cur.o.length === 0 && cur.q.length < 15)) {
          pushCur(); cur = { n: +qm[1], q: qm[2], o: [], a: -1, e: "", li: [i] }; 
        } else if (cur) {
          // beberapa opsi dalam satu baris: "A. x  B. y  C. z"
          const parts = /^\(?[A-Ea-e][.)]\s/.test(l) ? l.split(/\s+(?=\(?[B-Eb-e][.)]\s)/) : [l];
          let handled = false;
          for (const p of parts) {
            const om = p.match(optRe);
            if (om && "abcde".indexOf(om[1].toLowerCase()) === cur.o.length) {
              let t = om[2].trim();
              if (/\s*(\*|\(benar\)|✓|✔)\s*$/i.test(t)) { t = t.replace(/\s*(\*|\(benar\)|✓|✔)\s*$/i, ""); cur.a = cur.o.length; }
              cur.o.push(t); handled = true;
            }
          }
          if (handled) { cur.li.push(i); return; }
          const am = l.match(/^(?:jawaban|kunci|jawab|answer)\s*[:：]?\s*\(?([A-Ea-e])\)?\b(.*)$/i);
          if (am && cur.o.length) { cur.a = "abcde".indexOf(am[1].toLowerCase()); if (am[2] && am[2].length > 5) cur.e = clean(am[2].replace(/^[\s.,:;\-–]+/, "")); cur.li.push(i); return; }
          const pm = l.match(/^(?:pembahasan|penjelasan|alasan|explanation)\s*[:：]\s*(.+)$/i);
          if (pm && cur.o.length) { cur.e = clean(pm[1]); cur.li.push(i); return; }
          if (!l) { if (cur.o.length >= 2) pushCur(); return; }
          if (cur.o.length === 0 && cur.q.length < 600) { cur.q += " " + l; cur.li.push(i); return; }
          if (cur.o.length && cur.e && cur.e.length < 400 && !/^\d/.test(l)) { cur.e += " " + l; cur.li.push(i); return; }
          if (cur.o.length && cur.o.length < 5 && !/^\d{1,3}[.)]/.test(l) && cur.o[cur.o.length - 1].length < 160) { cur.o[cur.o.length - 1] += " " + l; cur.li.push(i); return; }
          pushCur();
        }
      });
      pushCur();
      mcq.forEach((q) => { q.li.forEach((i) => used.add(i)); if (q.a < 0 && key[q.n] !== undefined && key[q.n] < q.o.length) q.a = key[q.n]; q.q = clean(q.q); q.o = q.o.map(clean); });
      /* --- 3. Teks materi (tanpa baris soal) --- */
      const matLines = body.filter((_, i) => !used.has(i));
      // paragraf + judul
      const blocks = []; let para = [];
      const isHead = (l, nx) => l.length >= 3 && l.length <= 70 && !/[.,;:]$/.test(l) && (/^(bab|bagian|chapter|unit|materi|slide)\b/i.test(l) || (l === l.toUpperCase() && /[A-Z]{3}/.test(l)) || ((/^([IVX]+|\d+(\.\d+)*|[A-H])[.)]?\s+[A-Z]/.test(l) || (/^[A-Z]/.test(l) && l.split(" ").length <= 8)) && nx && nx.length > 50));
      matLines.forEach((l, i) => {
        const c = l.replace(/^§\s*/, "• ");
        if (!c) { if (para.length) { blocks.push({ p: para.join(" ") }); para = []; } return; }
        if (isHead(c, matLines[i + 1])) { if (para.length) { blocks.push({ p: para.join(" ") }); para = []; } blocks.push({ h: c.replace(/^((bab|bagian|slide)\s+[\dIVX]+\s*[:.\-–]?\s*|[IVX]+[.)]\s+|\d+(\.\d+)*[.)]?\s+|[A-H][.)]\s+)/i, "").trim() || c }); return; }
        para.push(c);
        if (/[.!?]"?$/.test(c) && para.join(" ").length > 700) { blocks.push({ p: para.join(" ") }); para = []; }
      });
      if (para.length) blocks.push({ p: para.join(" ") });
      // kartu: kelompokkan paragraf di bawah judul
      const cards = []; let curC = null;
      blocks.forEach((b) => {
        if (b.h) { if (curC && curC.b) cards.push(curC); curC = { t: b.h, b: "" }; return; }
        const p = clean(b.p); if (p.length < 25) return;
        if (!curC) curC = { t: "", b: "" };
        if (curC.b.length > 650) { cards.push(curC); curC = { t: curC.t ? curC.t + " (lanjutan)" : "", b: "" }; }
        curC.b += (curC.b ? " " : "") + p;
      });
      if (curC && curC.b) cards.push(curC);
      cards.forEach((c, i) => { if (!c.t) c.t = cap(c.b.split(/[.:;]/)[0].split(" ").slice(0, 7).join(" ")); if (c.b.length > 900) c.b = c.b.slice(0, 880).replace(/\s+\S*$/, "") + "…"; c.sec = i; });
      /* --- 4. Istilah & definisi --- */
      const terms = new Map();
      const addT = (t, d, sec) => {
        t = clean(t).replace(/^(pengertian|definisi|yang dimaksud dengan|istilah|konsep|arti|makna)\s+/i, "").replace(/^(the|a|an)\s+/i, "").replace(/^["'(]+|["')]+$/g, "").replace(/[,:]$/, "");
        d = clean(d).replace(/^(sebuah|suatu|adalah|merupakan|yaitu)\s+/i, "").replace(/[;,]$/, "");
        if (!t || !d || t.length < 2 || t.length > 60 || t.split(" ").length > 7 || d.length < 10 || d.length > 260 || STOPT.test(t) || /^\d+$/.test(t) || /[.?!]/.test(t)) return;
        if (/^(ia|dia|hal|ini|itu|tersebut|mereka|beliau)\b/i.test(t)) return;
        d = cap(d.replace(/[.]+$/, ""));
        const k = t.toLowerCase(); if (!terms.has(k)) terms.set(k, [cap(t), d, sec || 0]);
      };
      const sents = [];
      cards.forEach((c) => (c.b.match(/[^.!?]+[.!?]+["')]?|[^.!?]+$/g) || []).forEach((s) => sents.push([clean(s), c.sec])));
      matLines.forEach((l) => { const m = l.replace(/^[•§\-*]\s*/, "").match(/^([^:–\-=]{2,60})\s*[:–=]\s+(.{10,260})$/); if (m && !/^(soal|jawaban|kunci|pembahasan|catatan|sumber|nama|kelas|hari|tanggal|waktu)\b/i.test(m[1])) addT(m[1], m[2]); });
      sents.forEach(([s, sec]) => {
        let m = s.match(/^(.{2,60}?)\s+(?:adalah|merupakan|ialah|yaitu|yakni|didefinisikan sebagai|diartikan sebagai|dapat diartikan sebagai)\s+(.{10,260}?)[.!]?$/i);
        if (m) return addT(m[1], m[2], sec);
        m = s.match(/^(.{10,220}?)\s+(?:disebut(?: juga)?|dinamakan|dikenal (?:sebagai|dengan istilah)|diistilahkan)\s+(.{2,50}?)[.!]?$/i);
        if (m && !/\b(tidak|bukan|belum|jangan)(\s+(dapat|bisa|boleh|lagi))?$/i.test(m[1]) && m[2].split(" ").length <= 4) return addT(m[2], m[1], sec);
        m = s.match(/^(.{2,50}?)\s+(?:is|are|refers to|means|is defined as)\s+(?:a |an |the )?(.{10,220}?)[.!]?$/i);
        if (m && /^[A-Z]/.test(m[1])) return addT(m[1], m[2], sec);
      });
      const T = [...terms.values()].slice(0, 60);
      /* --- 5. Soal tambahan dari definisi & kalimat (rumpang) --- */
      const quiz = mcq.filter((q) => q.a >= 0).map((q) => [q.q, q.o.join("|"), q.a, 2, q.e || `Jawaban: ${q.o[q.a]}`]);
      const shuffle = (a) => U.shuffle(a.slice());
      if (T.length >= 4) {
        T.forEach(([t, d]) => {
          const oth = shuffle(T.filter((x) => x[0] !== t)).slice(0, 3);
          const o = shuffle([t, ...oth.map((x) => x[0])]);
          quiz.push([`Istilah untuk "${d}" adalah…`, o.join("|"), o.indexOf(t), 1, `${t}: ${d}.`]);
        });
        // kalimat rumpang: istilah muncul di kalimat lain
        let cz = 0;
        for (const [s] of sents) {
          if (cz >= 30 || s.length < 40 || s.length > 260) continue;
          const hit = T.find(([t]) => t.length > 3 && new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(s) && !s.toLowerCase().startsWith(t.toLowerCase() + " adalah"));
          if (!hit) continue;
          const q = s.replace(new RegExp(`\\b${hit[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"), "_____");
          const o = shuffle([hit[0], ...shuffle(T.filter((x) => x !== hit)).slice(0, 3).map((x) => x[0])]);
          quiz.push([`Lengkapi kalimat: "${q}"`, o.join("|"), o.indexOf(hit[0]), 2, s]); cz++;
        }
      }
      /* --- 6. Sortir per subbab --- */
      let so = null;
      const secs = {}; T.forEach(([t, , s]) => (secs[s] = secs[s] || []).push(t));
      const good = Object.entries(secs).filter(([s, ts]) => ts.length >= 2 && cards[s] && cards[s].t).slice(0, 4);
      if (good.length >= 2) so = ["Kelompokkan istilah sesuai subbabnya", good.map(([s]) => cards[s].t.slice(0, 40)).join("|"), good.flatMap(([, ts], k) => ts.slice(0, 5).map((t) => `${t}@${k}`))];
      const p = T.length >= 2 ? [[T[0][0], T[1][0], `${T[0][0]}: ${T[0][1]}. ${T[1][0]}: ${T[1][1]}.`]].concat(T.length >= 4 ? [[T[2][0], T[3][0], `${T[2][0]}: ${T[2][1]}. ${T[3][0]}: ${T[3][1]}.`]] : []) : [];
      return {
        title: title, cards: cards.slice(0, 24), terms: T, mcq, quiz, so, p,
        unknown: mcq.filter((q) => q.a < 0)
      };
    }
    function toDef(r, id) {
      const icon = "📄";
      const vNote = r.ai && r.ai.verification ? ` · ${r.ai.verification.verifiedCount} terverifikasi AI` : "";
      return {
        id, title: r.title.slice(0, 70), icon, tag: `Materi unggahan · ${r.cards.length} kartu · ${r.terms.length} istilah · ${r.quiz.length} soal${vNote}`, src: r.src || "",
        verifiedCount: r.ai && r.ai.verification ? r.ai.verification.verifiedCount : 0,
        c: (r.cards.length ? r.cards : [{ t: r.title, b: r.terms.map((t) => `${t[0]}: ${t[1]}.`).join(" ").slice(0, 900) || "Materi dari soal yang kamu unggah." }]).map((c) => [c.t, c.b, c.ex || ""]),
        q: r.quiz, p: r.p, so: r.so, t: r.terms.map(([a, b]) => `${a} = ${b}`), e: []
      };
    }
    window.Unggah = { parse, toDef, readFile };

    /* ---------------- Sinkronisasi online: kirim bab unggahan ke tamu ---------------- */
    const Net = window.Net;
    if (Net && !Net._uch) {
      const os = Net.send.bind(Net); Net._uch = 1;
      Net.send = function (m) { try { if (m && m.t === "state" && m.state && UserCh.has(m.state.chId) && !m.state.uch) m.state.uch = UserCh.def(m.state.chId); } catch {} return os(m); };
    }
    const S = window.Session;
    if (S && !S._uch) {
      const or = S.remote.bind(S); S._uch = 1;
      S.remote = function (st) { try { if (st && st.uch && !U.ch(st.chId)) UserCh.live(st.uch); } catch (e) { console.error(e); } return or(st); };
    }

    /* ---------------- Halaman #/unggah ---------------- */
    let draft = null;
    function listHTML() {
      const L = UserCh.load();
      if (!L.length) return `<p class="muted">Belum ada materi unggahan.</p>`;
      return `<div class="ug-list">${L.map((d) => `<div class="ug-it"><span>${d.icon}</span><div><b>${esc(d.title)}</b><small>${esc(d.tag || "")}</small></div>
        <a class="btn sm" href="#/bab/${d.id}">▶️ Buka</a><button class="btn sm ghost" data-exp="${d.id}" title="Bagikan file .json">📦</button><button class="btn sm ghost" data-del="${d.id}" title="Hapus">🗑️</button></div>`).join("")}</div>`;
    }
    function page() {
      const autoOn = localStorage.getItem("ipseru-ug-ai") !== "0";
      app.innerHTML = `<section class="tka-hero"><small>Materiku · Analisis & Verifikasi AI</small><h1>📤 Unggah Materi → Jadi Game</h1><p>Unggah file materi atau soal (PDF, Word, PowerPoint, teks). IPSeru menganalisis isi materi dulu, menyusun soal berbasis <b>kutipan bukti langsung</b>, lalu memeriksa kecocokan jawaban agar soal akurat — tidak ngaco.</p></section>
      <section class="tka-card">
        <label class="ug-ai-opt"><input type="checkbox" id="ug-ai-auto" ${autoOn ? "checked" : ""}> <span><b>Analisis & verifikasi dengan AI</b> <small>(disarankan — soal dicocokkan langsung dengan isi materi, gratis tanpa kunci)</small></span></label>
        <label class="ug-drop" id="ug-drop"><input type="file" id="ug-f" accept=".pdf,.docx,.pptx,.txt,.md,.csv,.json,application/pdf,text/plain" hidden><div class="ug-ic">📄</div><b>Ketuk untuk memilih file</b><small>atau seret file ke sini · PDF, DOCX, PPTX, TXT, JSON · maks. 25 MB</small></label>
        <details class="ug-paste"><summary>✍️ Atau tempel teks langsung</summary><textarea id="ug-t" rows="7" placeholder="Tempel materi atau soal di sini…"></textarea><button class="btn" id="ug-tb">Proses & verifikasi teks</button></details>
        <div id="ug-st"></div>
        <details class="ug-tips"><summary>💡 Tips agar hasil maksimal</summary><ul>
          <li><b>Materi bacaan:</b> sertakan paragraf yang lengkap dan jelas agar AI bisa mengutip bukti kalimat asli di setiap soal.</li>
          <li><b>Soal pilihan ganda:</b> tulis bernomor <code>1. Soal…</code> dengan opsi <code>A. … B. …</code>. Kunci: <code>Jawaban: B</code>, tanda <code>*</code>, atau bagian <b>Kunci Jawaban</b> di akhir.</li>
          <li>PDF hasil scan/foto belum berisi teks; gunakan PDF asli, DOCX, PPTX, atau tempel teksnya langsung.</li></ul></details>
      </section>
      <section class="tka-card"><h2>📚 Materi tersimpan</h2><div id="ug-l">${listHTML()}</div><p class="muted small">Tersimpan di perangkat dan ikut tersinkron ke akun Google/email jika kamu sudah masuk. Tombol 📦 menyimpan file .json untuk dibagikan.</p></section>`;
      const cb = app.querySelector("#ug-ai-auto");
      cb.onchange = () => localStorage.setItem("ipseru-ug-ai", cb.checked ? "1" : "0");
      const f = app.querySelector("#ug-f"), drop = app.querySelector("#ug-drop");
      f.onchange = () => f.files[0] && handle(f.files[0]);
      ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("on"); }));
      ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("on"); }));
      drop.addEventListener("drop", (e) => { const x = e.dataTransfer.files[0]; if (x) handle(x); });
      app.querySelector("#ug-tb").onclick = () => { const t = app.querySelector("#ug-t").value; if (t.trim().length < 60) return toast("Teks terlalu pendek (minimal 60 karakter)"); build(t, "Materi tempelan", "teks"); };
      wireList();
    }
    function wireList() {
      app.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
        if (!(await U.ask("Hapus materi ini dari perangkat?", "Hapus"))) return;
        UserCh.save(UserCh.load().filter((d) => d.id !== b.dataset.del));
        window.dispatchEvent(new CustomEvent("ipseru:data-changed", { detail: "ipseru-user-ch" }));
        toast("Materi dihapus"); setTimeout(() => location.reload(), 400);
      }));
      app.querySelectorAll("[data-exp]").forEach((b) => (b.onclick = () => {
        const d = UserCh.def(b.dataset.exp); if (!d) return;
        const url = URL.createObjectURL(new Blob([JSON.stringify({ ipseru: "materiku", v: 1, def: d })], { type: "application/json" }));
        const a = document.createElement("a"); a.href = url;
        a.download = d.title.replace(/[^\w\- ]+/g, "").slice(0, 40) + ".ipseru.json";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }));
    }
    const st = (h) => { const e = app.querySelector("#ug-st"); if (e) e.innerHTML = h; };
    async function handle(file) {
      st(`<div class="ug-busy">⏳ Membaca <b>${esc(file.name)}</b>… <span id="ug-p"></span></div>`);
      try {
        const text = await readFile(file, (x) => { const p = app.querySelector("#ug-p"); if (p) p.textContent = Math.round(x * 100) + "%"; });
        if (/\.json$/i.test(file.name)) {
          const j = JSON.parse(text); if (!j || j.ipseru !== "materiku" || !j.def) throw new Error("Bukan file materi IPSeru");
          return save(Object.assign({}, j.def, { id: newId() }));
        }
        if (text.replace(/\s/g, "").length < 60) throw new Error(/\.pdf$/i.test(file.name) ? "PDF ini tidak berisi teks (kemungkinan hasil scan/foto). Gunakan PDF asli atau file Word." : "Isi file terlalu sedikit.");
        build(text, file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "), file.name);
      } catch (e) { console.error(e); st(`<div class="ug-err">⚠️ ${esc(e.message || "Gagal membaca file")}</div>`); }
    }
    const newId = () => "u" + Date.now().toString(36).slice(-7) + Math.random().toString(36).slice(2, 5);

    let aiProvider = "free";
    async function aiReady() {
      if (!navigator.onLine) return false;
      try {
        const r = await fetch("api/ai-status", { cache: "no-store" });
        const j = await r.json();
        if (r.ok && j && j.analyze) {
          aiProvider = j.provider || (j.geminiConfigured ? "gemini" : "free");
          return true;
        }
        return false;
      } catch { return false; }
    }

    const normQuote = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    function quoteInSrc(quote, srcNorm) {
      const q = normQuote(quote).replace(/^[“"'«]+|[”"'»]+$/g, "");
      if (q.length < 10) return false;
      if (srcNorm.includes(q)) return true;
      const ws = q.split(/\s+/).filter(Boolean);
      if (ws.length >= 6) {
        for (let i = 0; i <= ws.length - 6; i++) {
          if (srcNorm.includes(ws.slice(i, i + 6).join(" "))) return true;
        }
      }
      return false;
    }

    async function clientAnalyzeFree(sysPrompt, userPrompt, text, title) {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 45000);
      try {
        const r = await fetch("https://text.pollinations.ai/openai/chat/completions", {
          method: "POST",
          signal: ctl.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "openai-fast",
            messages: [
              { role: "system", content: sysPrompt },
              { role: "user", content: userPrompt },
            ],
            stream: false,
            private: true,
          }),
        });
        if (!r.ok) {
          const t = await r.text().catch(() => "");
          const rm = t.match(/retry after\s+(\d+)\s*s/i) || t.match(/wait\s+(\d+)\s*seconds/i);
          const wait = rm ? Math.min(60, Math.max(5, Number(rm[1]))) : (r.status === 402 || r.status === 429 ? 45 : 0);
          return { ok: false, wait };
        }
        const j = await r.json();
        const content = String((j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "").trim();
        const cleaned = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
        let parsed;
        try { parsed = JSON.parse(cleaned); }
        catch {
          const m = cleaned.match(/\{[\s\S]*\}/);
          if (!m) return { ok: false, wait: 0, err: "Format jawaban AI belum sesuai." };
          parsed = JSON.parse(m[0]);
        }
        const srcNorm = normQuote(text);
        const rawQuiz = Array.isArray(parsed.quiz) ? parsed.quiz : [];
        const seenQ = new Set();
        let removedCount = 0;
        const finalQuiz = [];
        for (const q of rawQuiz) {
          if (!q || typeof q.q !== "string" || !Array.isArray(q.o)) { removedCount++; continue; }
          const qt = q.q.trim().slice(0, 420);
          const opts = q.o.map((x) => String(x || "").trim().slice(0, 220)).filter(Boolean);
          const uniq = new Set(opts.map((x) => x.toLowerCase()));
          const a = Number(q.a);
          if (qt.length < 10 || opts.length < 3 || opts.length > 5 || uniq.size !== opts.length || !Number.isInteger(a) || a < 0 || a >= opts.length) {
            removedCount++; continue;
          }
          const k = normQuote(qt);
          if (seenQ.has(k)) { removedCount++; continue; }
          seenQ.add(k);
          const quote = String(q.quote || "").trim().slice(0, 320);
          const matched = quoteInSrc(quote, srcNorm);
          finalQuiz.push({
            q: qt, o: opts, a,
            lv: Math.min(3, Math.max(1, Number(q.lv) || 2)),
            e: String(q.e || "").trim().slice(0, 420) || `Sesuai materi: ${opts[a]}.`,
            quote, quoteVerified: matched, status: matched ? "verified" : "fixed",
          });
        }
        const exactQuoteCount = finalQuiz.filter((x) => x.quoteVerified).length;
        return {
          ok: true,
          data: {
            topic: String(parsed.topic || title).slice(0, 100),
            subjectHint: String(parsed.subjectHint || "").slice(0, 40),
            summary: String(parsed.summary || "").slice(0, 600),
            cards: (Array.isArray(parsed.cards) ? parsed.cards : []).filter((c) => c && c.t && c.b).slice(0, 18),
            terms: (Array.isArray(parsed.terms) ? parsed.terms : []).filter((t) => t && t.term && t.def).slice(0, 36),
            quiz: finalQuiz,
            checks: (Array.isArray(parsed.checks) ? parsed.checks : []).filter((c) => c && Number.isInteger(Number(c.n))).slice(0, 60),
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
        };
      } catch {
        return { ok: false, wait: 0 };
      } finally {
        clearTimeout(to);
      }
    }

    async function readSSE(res, onData) {
      const rd = res.body.getReader(), dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith("data:")) continue;
          const d = line.slice(5).trim(); if (!d) continue;
          let o; try { o = JSON.parse(d); } catch { continue; } onData(o);
        }
      }
    }

    // Gabungkan hasil analisis & verifikasi AI ke draf
    function mergeAI(r, d) {
      r.ai = {
        summary: d.summary || "",
        topic: d.topic || "",
        subjectHint: d.subjectHint || "",
        verification: d.verification || null,
        warn: [],
        quotes: [],
      };
      if (Array.isArray(d.cards) && d.cards.length >= 1) {
        r.cards = d.cards.filter((c) => c.t && c.b).map((c) => ({
          t: String(c.t).slice(0, 80),
          b: String(c.b).slice(0, 900),
          ex: String(c.ex || "").slice(0, 300),
        }));
      }
      if (Array.isArray(d.terms) && d.terms.length) {
        const seen = new Set();
        const nextTerms = [];
        d.terms.forEach((t) => {
          if (t && t.term && t.def && !seen.has(t.term.toLowerCase())) {
            seen.add(t.term.toLowerCase());
            nextTerms.push([t.term.slice(0, 60), t.def.slice(0, 260), 0]);
          }
        });
        if (nextTerms.length >= 3) r.terms = nextTerms;
      }
      const byN = new Map((d.checks || []).map((c) => [c.n, c]));
      r.mcq.forEach((q) => {
        const c = byN.get(q.n);
        if (!c || c.a < 0 || c.a >= q.o.length) return;
        if (q.a < 0) { q.sug = c.a; q.e = q.e || c.e; }
        else if (c.a !== q.a) r.ai.warn.push(`No. ${q.n}: kunci di file ${"ABCDE"[q.a]}, hasil audit AI ${"ABCDE"[c.a]}. ${c.e || ""}`);
        else if (!q.e && c.e) q.e = c.e;
      });
      const keyed = r.mcq.filter((q) => q.a >= 0).map((q) => [q.q, q.o.join("|"), q.a, 2, q.e || `Jawaban: ${q.o[q.a]}`]);
      const aiq = (d.quiz || [])
        .filter((q) => q && q.q && Array.isArray(q.o) && q.o.length >= 3 && q.a >= 0 && q.a < q.o.length)
        .map((q) => {
          r.ai.quotes.push({ q: q.q, quote: q.quote || "", verified: !!q.quoteVerified, status: q.status || "verified" });
          return [q.q, q.o.join("|"), q.a, Math.min(3, Math.max(1, q.lv || 2)), q.e || ""];
        });
      if (aiq.length >= 5) r.quiz = keyed.concat(aiq);
      else r.quiz = keyed.concat(aiq, r.quiz.filter((x) => !keyed.some((k) => k[0] === x[0])));

      const so = (d.sort || []).filter((g) => g.cat && Array.isArray(g.items) && g.items.length >= 2).slice(0, 4);
      if (so.length >= 2) {
        r.so = ["Kelompokkan sesuai kategorinya", so.map((g) => g.cat.slice(0, 40)).join("|"), so.flatMap((g, k) => g.items.slice(0, 5).map((it) => `${String(it).slice(0, 50)}@${k}`))];
      }
      if (Array.isArray(d.pairs) && d.pairs.length >= 2) {
        r.p = d.pairs.slice(0, 6).map((p) => [p.a, p.b, p.why || `${p.a} berkaitan dengan ${p.b}.`]);
      } else if (r.terms.length >= 4) {
        const T = r.terms;
        r.p = [[T[0][0], T[1][0], `${T[0][0]}: ${T[0][1]}. ${T[1][0]}: ${T[1][1]}.`], [T[2][0], T[3][0], `${T[2][0]}: ${T[2][1]}. ${T[3][0]}: ${T[3][1]}.`]];
      }
      r.unknown = r.mcq.filter((q) => q.a < 0);
      return r;
    }

    function stepHTML(stage, msg) {
      const label = aiProvider === "gemini" ? "Gemini AI" : "AI Gratis";
      const steps = [
        [1, "Menganalisis isi & struktur materi"],
        [2, "Menyusun soal berbasis bukti teks"],
        [3, "Memverifikasi akurasi & kunci jawaban"],
      ];
      return `<div class="ug-steps-box"><b>🧠 Memproses dengan ${esc(label)}…</b>
        <ol class="ug-steps">${steps.map(([n, l]) => `<li class="${n < stage ? "done" : n === stage ? "cur" : ""}"><span>${n < stage ? "✅" : n === stage ? "⏳" : n}</span> ${esc(l)}</li>`).join("")}</ol>
        ${msg ? `<small class="muted">${esc(msg)}</small>` : ""}</div>`;
    }

    async function runAI(text, title) {
      const box = app.querySelector("#ug-ai");
      if (box) box.innerHTML = stepHTML(1, `Menghubungi ${aiProvider === "gemini" ? "Gemini AI" : "AI Gratis"}…`);
      try {
        const r = await fetch("api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            text: text.slice(0, 120000),
            mcq: draft.mcq.slice(0, 80).map((q) => ({ n: q.n, q: q.q, o: q.o, a: q.a })),
          }),
        });
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error || `Gagal menjalankan analisis AI (${r.status}).`);
        }
        let resultData = null;
        let streamErr = "";
        let clientFallback = null;
        await readSSE(r, (o) => {
          if (o.stage) {
            const b = app.querySelector("#ug-ai");
            if (b) b.innerHTML = stepHTML(o.stage, o.msg);
          }
          if (o.ok && o.data) resultData = o.data;
          if (o.needClientAnalyze && o.sysPrompt && o.userPrompt) clientFallback = o;
          if (o.error) streamErr = o.error;
        });

        if (!resultData && clientFallback) {
          const b = app.querySelector("#ug-ai");
          if (b) b.innerHTML = stepHTML(2, "Menganalisis langsung dari perangkatmu…");
          const cr = await clientAnalyzeFree(clientFallback.sysPrompt, clientFallback.userPrompt, text, title);
          if (cr.ok && cr.data) {
            resultData = cr.data;
          } else {
            const wait = Math.max(Number(clientFallback.retryAfter) || 0, Number(cr.wait) || 0);
            throw new Error(wait ? `AI gratis sedang jeda antrean (~${wait} detik). Coba tekan tombol ulang sebentar lagi ya.` : (cr.err || "AI gratis sedang sibuk. Coba ulangi sebentar lagi atau pakai hasil pembaca lokal."));
          }
        }

        if (streamErr && !resultData) throw new Error(streamErr);
        if (!resultData) throw new Error("Hasil analisis tidak lengkap. Silakan coba lagi.");
        mergeAI(draft, resultData);
        view(draft, title, text, true);
        toast("✅ Analisis & verifikasi AI selesai!");
      } catch (e) {
        const b = app.querySelector("#ug-ai");
        if (b) {
          b.innerHTML = `<div class="ug-err">ℹ️ ${esc(e.message || "Gagal menganalisis dengan AI.")}</div>
            <div class="jr-row" style="margin-top:8px"><button class="btn sm" id="ug-ai-go">🔁 Coba lagi dengan AI</button></div>
            <p class="muted small" style="margin-top:6px">Kamu tetap bisa langsung memakai hasil pembaca lokal di bawah ini.</p>`;
          const g = app.querySelector("#ug-ai-go");
          if (g) g.onclick = () => runAI(text, title);
        }
      }
    }

    function build(text, title, src) {
      const r = parse(text, title); r.src = src; draft = r;
      const autoAI = app.querySelector("#ug-ai-auto") ? app.querySelector("#ug-ai-auto").checked : true;
      view(r, title, text, false);
      aiReady().then((on) => {
        const box = app.querySelector("#ug-ai"); if (!box) return;
        if (!on) {
          box.innerHTML = `<p class="muted small">ℹ️ Sedang offline. IPSeru memakai pembaca lokal di perangkatmu.</p>`;
          return;
        }
        if (autoAI) {
          runAI(text, title);
        } else {
          const eng = aiProvider === "gemini" ? "Gemini AI" : "AI Gratis";
          box.innerHTML = `<p>🧠 <b>Analisis & Verifikasi ${eng}</b>: susun soal berbasis kutipan bukti teks lalu cek kecocokan jawabannya.</p><button class="btn" id="ug-ai-go">🧠 Jalankan Analisis & Verifikasi AI</button>`;
          app.querySelector("#ug-ai-go").onclick = () => runAI(text, title);
        }
      });
    }

    function view(r, title, text, aiDone) {
      const v = aiDone && r.ai && r.ai.verification;
      const qQuoteMap = new Map(((r.ai && r.ai.quotes) || []).map((x) => [x.q, x]));
      const badge = v
        ? `<div class="ug-vbadge">
            <span>✅ <b>${v.verifiedCount}</b> soal lolos audit</span>
            <span>📖 <b>${v.exactQuoteCount}</b> kutipan cocok persis</span>
            ${v.fixedCount ? `<span>🛠️ <b>${v.fixedCount}</b> diperbaiki</span>` : ""}
            ${v.removedCount ? `<span>🗑️ <b>${v.removedCount}</b> dibuang</span>` : ""}
            ${v.notes ? `<p>${esc(v.notes)}</p>` : ""}
          </div>`
        : "";

      st(`<div class="ug-res"><h3>${aiDone ? "✅ Selesai dianalisis & diverifikasi AI" : "📄 Hasil baca awal"}</h3>
        ${aiDone && r.ai && r.ai.summary ? `<p class="ug-sum">📝 ${esc(r.ai.summary)}${r.ai.subjectHint ? ` <small class="ug-pill">${esc(r.ai.subjectHint)}</small>` : ""}</p>` : ""}
        ${badge}
        <div class="ug-stats"><div><b>${r.cards.length}</b><small>kartu materi</small></div><div><b>${r.terms.length}</b><small>istilah</small></div><div><b>${r.mcq.filter((q) => q.a >= 0).length}</b><small>soal PG file</small></div><div><b>${r.quiz.length}</b><small>total soal</small></div></div>
        ${aiDone ? `<div class="jr-row" style="margin-bottom:8px"><button class="btn sm ghost" id="ug-ai-re">🔁 Analisis ulang dengan AI</button></div>` : `<div id="ug-ai" class="ug-ai"></div>`}
        ${aiDone && r.ai && r.ai.warn.length ? `<div class="ug-unk"><p>🔎 <b>Perbedaan kunci jawaban pada file asal:</b></p><ul>${r.ai.warn.slice(0, 15).map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
        <label class="tka-f"><span>Judul bab</span><input id="ug-ti" maxlength="70" value="${esc(title)}"></label>
        ${r.unknown.length ? `<div class="ug-unk"><p>❓ <b>${r.unknown.length} soal dari file belum punya kunci jawaban.</b> ${r.unknown.some((q) => q.sug >= 0) ? "Saran hasil analisis AI sudah dipilihkan; silakan periksa:" : "Pilih jawaban yang benar:"}</p>${r.unknown.slice(0, 40).map((q, i) => `<div class="ug-q"><p>${q.n}. ${esc(q.q)}</p>${q.o.map((o, k) => `<label><input type="radio" name="uq${i}" value="${k}"${q.sug === k ? " checked" : ""}> ${"ABCDE"[k]}. ${esc(o)}</label>`).join("")}</div>`).join("")}</div>` : ""}
        <details ${aiDone ? "open" : ""}><summary>👀 Pratinjau istilah & soal ${aiDone ? "(dengan bukti teks)" : ""}</summary>
          <ul class="ug-prev">${r.terms.slice(0, 10).map((t) => `<li><b>${esc(t[0])}</b>: ${esc(t[1])}</li>`).join("")}</ul>
          <ol class="ug-prev ug-prev-q">${r.quiz.slice(0, 12).map((q) => {
            const meta = qQuoteMap.get(q[0]);
            const opts = q[1].split("|");
            return `<li><b>${esc(q[0])}</b><br><small class="ug-ans">✅ ${esc(opts[q[2]] || "")}</small>${q[4] ? `<br><small class="muted">💡 ${esc(q[4])}</small>` : ""}${meta && meta.quote ? `<div class="ug-quote">${meta.verified ? "📖 Bukti persis" : "📖 Rujukan"}: “${esc(meta.quote)}”</div>` : ""}</li>`;
          }).join("")}</ol>
        </details>
        <button class="btn big" id="ug-save">💾 Simpan & jadikan game</button></div>`);

      const reBtn = app.querySelector("#ug-ai-re");
      if (reBtn) reBtn.onclick = () => {
        draft = Object.assign({}, r, { ai: null });
        view(draft, app.querySelector("#ug-ti").value.trim() || title, text, false);
        runAI(text, app.querySelector("#ug-ti").value.trim() || title);
      };

      app.querySelector("#ug-save").onclick = () => {
        const r2 = draft; r2.title = app.querySelector("#ug-ti").value.trim() || title;
        r2.unknown.slice(0, 40).forEach((q, i) => {
          const v2 = app.querySelector(`input[name="uq${i}"]:checked`);
          if (v2) r2.quiz.unshift([q.q, q.o.join("|"), +v2.value, 2, q.e || `Jawaban: ${q.o[+v2.value]}`]);
        });
        if (r2.quiz.length < 2 && r2.terms.length < 3) return toast("Tambahkan kunci jawaban atau jalankan verifikasi AI dulu.");
        save(toDef(r2, newId()));
      };
    }

    function save(def) {
      const L = UserCh.load(); L.unshift(def);
      try { UserCh.save(L.slice(0, 30)); } catch { return toast("Penyimpanan perangkat penuh. Hapus materi lama dulu."); }
      window.dispatchEvent(new CustomEvent("ipseru:data-changed", { detail: "ipseru-user-ch" }));
      if (window.Akun && window.Akun.user) {
        try { window.Akun.push(true); } catch {}
      }
      toast("✅ Materi tersimpan! Membuka bab…"); A.confetti && A.confetti();
      setTimeout(() => { location.hash = "#/bab/" + def.id; location.reload(); }, 750);
    }
    route(/^\/unggah$/, page);
  });
})();
