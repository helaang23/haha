/* =========================================================
   IPSeru! — 👤 Akun & sinkron progres (Firebase Modular v11)
   - Masuk/daftar dengan Google (Gmail) atau email + kata sandi
   - Cloud Firestore terstruktur (native maps & subkoleksi, tanpa PII publik)
   - Tetap mendukung cadangan file (ekspor/impor)
   ========================================================= */
(function () {
  const W = (window.APP_EXT = window.APP_EXT || []);
  const FBV = "11.4.0";

  const OperationType = {
    CREATE: "create",
    UPDATE: "update",
    DELETE: "delete",
    LIST: "list",
    GET: "get",
    WRITE: "write",
  };

  W.push(function (A) {
    const { Profile, store, route, toast, el: app } = A;
    const $ = (s, r = document) => r.querySelector(s);
    const esc = (s) => U.esc(s);
    const META = "ipseru-sync";
    const K_LOG = "ipseru-log";
    const K_JAD = "ipseru-jadwal";
    const K_NIL = "ipseru-nilai";
    const K_TGT = "ipseru-target";
    const K_TKA = "ipseru-tka-last";
    const K_USER_CH = "ipseru-user-ch";

    let cfgCache = null;
    let cfgLoaded = false;
    let fb = null;
    let fbInitPromise = null;
    let user = null;
    let dirty = false;
    let syncing = false;
    let timer = null;
    let state = "";
    let unsubAuth = null;

    /* ---------- Helper sanitasi dokumen sesuai firestore.rules ---------- */
    const safeId = (s, fallback) => {
      const cleaned = String(s || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 120);
      return cleaned || fallback;
    };
    const isDateStr = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
    const todayStr = () => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const clampInt = (n, min, max, def = 0) => {
      const v = Math.round(Number(n));
      if (!Number.isFinite(v)) return def;
      return Math.min(max, Math.max(min, v));
    };
    const clampNum = (n, min, max, def = 0) => {
      const v = Number(n);
      if (!Number.isFinite(v)) return def;
      return Math.min(max, Math.max(min, v));
    };
    const stripUndefined = (obj) => {
      if (Array.isArray(obj)) return obj.map(stripUndefined).filter((x) => x !== undefined);
      if (obj && typeof obj === "object") {
        const out = {};
        for (const [k, v] of Object.entries(obj)) {
          if (v === undefined || typeof v === "function") continue;
          const clean = stripUndefined(v);
          if (clean !== undefined) out[k] = clean;
        }
        return out;
      }
      if (typeof obj === "number" && !Number.isFinite(obj)) return 0;
      return obj;
    };

    const isSafeImgUrl = (u) => {
      try {
        const p = new URL(String(u || ""));
        return p.protocol === "https:" || p.protocol === "http:";
      } catch {
        return false;
      }
    };

    function handleFirestoreError(error, operationType, path) {
      const errInfo = {
        error: error instanceof Error ? error.message : String(error),
        authInfo: {
          userId: user ? user.uid : undefined,
          email: user ? user.email : undefined,
          emailVerified: user ? user.emailVerified : undefined,
          isAnonymous: user ? user.isAnonymous : undefined,
        },
        operationType,
        path,
      };
      console.error("Firestore Error:", JSON.stringify(errInfo));
      return error;
    }

    /* ---------- Muat konfigurasi Firebase dari server atau config.js ---------- */
    async function loadConfig() {
      if (cfgLoaded) return cfgCache;
      cfgLoaded = true;
      const staticCfg = (window.IPSERU_CFG || {}).firebase || null;
      if (staticCfg && staticCfg.apiKey && staticCfg.projectId) {
        cfgCache = staticCfg;
        return cfgCache;
      }
      if (/^https?:$/.test(location.protocol)) {
        try {
          const r = await fetch("api/firebase-config", { cache: "no-store" });
          if (r.ok) {
            const j = await r.json();
            if (j && j.apiKey && j.projectId) {
              cfgCache = j;
              return cfgCache;
            }
          }
        } catch {}
      }
      return null;
    }

    /* ---------- Inisialisasi Firebase Modular SDK v11.4.0 ---------- */
    async function init() {
      if (fb) return fb;
      if (fbInitPromise) return fbInitPromise;
      fbInitPromise = (async () => {
        const cfg = await loadConfig();
        if (!cfg) return null;
        const base = `https://www.gstatic.com/firebasejs/${FBV}/`;
        const [appMod, authMod, fsMod] = await Promise.all([
          import(base + "firebase-app.js"),
          import(base + "firebase-auth.js"),
          import(base + "firebase-firestore.js"),
        ]);

        const appInstance = appMod.getApps().length
          ? appMod.getApp()
          : appMod.initializeApp(cfg);
        const auth = authMod.getAuth(appInstance);
        auth.languageCode = "id";

        // WAJIB: teruskan firestoreDatabaseId agar terhubung ke database named Enterprise AI Studio
        const db = cfg.firestoreDatabaseId
          ? fsMod.getFirestore(appInstance, cfg.firestoreDatabaseId)
          : fsMod.getFirestore(appInstance);

        fb = { app: appInstance, auth, db, authMod, fsMod, cfg };

        // Uji koneksi awal ke server Firestore (deteksi offline)
        try {
          await fsMod.getDocFromServer(fsMod.doc(db, "test", "connection"));
        } catch (err) {
          const msg = String((err && err.message) || "");
          if (/offline|unavailable/i.test(msg)) {
            console.warn("Firestore offline:", msg);
          }
        }

        if (unsubAuth) unsubAuth();
        unsubAuth = authMod.onAuthStateChanged(auth, async (u) => {
          user = u;
          if (u) {
            if (u.emailVerified) {
              await pull();
            } else {
              state = "⚠️ Verifikasi email dulu untuk mengaktifkan sinkron awan.";
            }
          } else {
            state = "";
          }
          renderHeader();
          if (/^#\/akun/.test(location.hash)) page();
        });
        return fb;
      })();
      try {
        return await fbInitPromise;
      } catch (err) {
        fbInitPromise = null;
        throw err;
      }
    }

    /* ---------- Gabung data lokal & awan ---------- */
    const byId = (a, b) => {
      const m = {};
      [...(a || []), ...(b || [])].forEach((x) => {
        if (x && x.id) m[x.id] = Object.assign(m[x.id] || {}, x);
      });
      return Object.values(m);
    };

    function mergeLog(loc, rem) {
      const o = { ...(rem || {}) };
      Object.entries(loc || {}).forEach(([d, e]) => {
        if (!e || typeof e !== "object") return;
        const r = o[d];
        o[d] = r
          ? {
              xp: Math.max(Number(r.xp) || 0, Number(e.xp) || 0),
              n: Math.max(Number(r.n) || 0, Number(e.n) || 0),
              min: Math.max(Number(r.min) || 0, Number(e.min) || 0),
            }
          : { xp: Number(e.xp) || 0, n: Number(e.n) || 0, min: Number(e.min) || 0 };
      });
      return o;
    }

    function mergeProfile(loc, rem) {
      if (!rem) return loc;
      if (!loc) return rem;
      const big = (loc.xp || 0) >= (rem.xp || 0) ? loc : rem;
      const sm = big === loc ? rem : loc;
      const ch = { ...(sm.ch || {}) };
      Object.entries(big.ch || {}).forEach(([id, c]) => {
        const o = ch[id];
        ch[id] = !o
          ? c
          : {
              ...o,
              ...c,
              read: [...new Set([...(o.read || []), ...(c.read || [])])],
              quiz: Math.max(o.quiz || 0, c.quiz || 0),
              hots: Math.max(o.hots || 0, c.hots || 0),
              sort: Math.max(o.sort || 0, c.sort || 0),
              played: Math.max(o.played || 0, c.played || 0),
              mg: { ...(o.mg || {}), ...(c.mg || {}) },
            };
      });
      const tka = [...(sm.tka || []), ...(big.tka || [])]
        .filter((x, i, a) => x && a.findIndex((y) => y && y.t === x.t) === i)
        .sort((a, b) => (a.t || 0) - (b.t || 0))
        .slice(-20);
      return {
        ...sm,
        ...big,
        ch,
        tka,
        name: big.name || sm.name || "",
        av: big.av || sm.av,
      };
    }

    /* ---------- Sanitasi payload Firestore ---------- */
    function buildProgressPayload(existingData, uid, serverTimestamp) {
      const p = Profile.d || {};
      const avEntries =
        p.av && typeof p.av === "object" && !Array.isArray(p.av)
          ? Object.entries(p.av).slice(0, 40)
          : [];
      const avatar = Object.fromEntries(avEntries);

      const chEntries = Object.entries(p.ch || {}).slice(0, 300);
      const chapters = Object.fromEntries(chEntries.map(([k, v]) => [k, stripUndefined(v)]));

      const rawLog = store.get(K_LOG) || {};
      const logKeys = Object.keys(rawLog).sort().slice(-450);
      const journalLog = {};
      logKeys.forEach((d) => {
        const e = rawLog[d];
        if (e && typeof e === "object") {
          journalLog[d] = {
            xp: clampInt(e.xp, 0, 10000000),
            n: clampInt(e.n, 0, 100000),
            min: clampInt(e.min, 0, 100000),
          };
        }
      });

      const rawTgt = store.get(K_TGT) || {};
      const target = {
        xp: clampInt(rawTgt.xp, 10, 5000, 60),
        min: clampInt(rawTgt.min, 5, 600, 30),
      };

      const tkaHistory = (Array.isArray(p.tka) ? p.tka : [])
        .slice(-20)
        .map((x) => stripUndefined(x));

      const tkaLast = store.get(K_TKA);
      const syncSnapshot = stripUndefined({
        hasTkaLast: !!tkaLast,
        lastSyncMs: Date.now(),
      });

      const base = {
        displayName: String(p.name || user.displayName || "").slice(0, 80),
        xp: clampInt(p.xp, 0, 100000000),
        games: clampInt(p.games, 0, 1000000),
        avatar,
        chapters,
        journalLog,
        target,
        tkaHistory,
        syncSnapshot,
        updatedAt: serverTimestamp(),
      };
      if (!existingData) {
        base.ownerId = uid;
        base.createdAt = serverTimestamp();
      }
      return base;
    }

    /* ---------- Sinkronisasi Tarik (Pull) ---------- */
    async function pull() {
      if (!user || !fb || !user.emailVerified || syncing) return;
      syncing = true;
      state = "⏳ Menyinkronkan…";
      renderHeader();
      const { db, fsMod } = fb;
      const { doc, collection, query, where, limit, getDoc, getDocs } = fsMod;
      const uid = user.uid;
      const userPath = `users/${uid}`;

      try {
        // 1. Dokumen progres utama
        let rem = null;
        try {
          const snap = await getDoc(doc(db, "users", uid));
          rem = snap.exists() ? snap.data() : null;
        } catch (err) {
          throw handleFirestoreError(err, OperationType.GET, userPath);
        }

        let changed = false;
        if (rem) {
          const remProfile = {
            name: rem.displayName || "",
            xp: Number(rem.xp) || 0,
            games: Number(rem.games) || 0,
            av: rem.avatar && Object.keys(rem.avatar).length ? rem.avatar : undefined,
            ch: rem.chapters || {},
            tka: Array.isArray(rem.tkaHistory) ? rem.tkaHistory : [],
          };
          const mergedP = mergeProfile(store.get("ipseru-profile") || Profile.d, remProfile);
          if (JSON.stringify(mergedP) !== JSON.stringify(store.get("ipseru-profile"))) {
            store.set("ipseru-profile", mergedP);
            Profile.d = mergedP;
            changed = true;
          }
          if (rem.journalLog) {
            const locLog = store.get(K_LOG) || {};
            const mLog = mergeLog(locLog, rem.journalLog);
            if (JSON.stringify(mLog) !== JSON.stringify(locLog)) {
              store.set(K_LOG, mLog);
              changed = true;
            }
          }
          if (rem.target && typeof rem.target === "object") {
            const locTgt = store.get(K_TGT);
            if (!locTgt) {
              store.set(K_TGT, rem.target);
              changed = true;
            }
          }
        }

        // 2. Subkoleksi jadwal (bounded query)
        try {
          const jQ = query(collection(db, "users", uid, "jadwal"), where("ownerId", "==", uid), limit(100));
          const jSnap = await getDocs(jQ);
          const remJad = jSnap.docs.map((d) => {
            const x = d.data();
            return { id: d.id, title: x.title, subject: x.subject || "", chapterId: x.chapterId || "", date: x.date, time: x.time || "", kind: x.kind || "", done: !!x.done, note: x.note || "" };
          });
          if (remJad.length) {
            const locJad = store.get(K_JAD) || [];
            const mJad = byId(remJad, locJad);
            if (JSON.stringify(mJad) !== JSON.stringify(locJad)) {
              store.set(K_JAD, mJad);
              changed = true;
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, `${userPath}/jadwal`);
        }

        // 3. Subkoleksi nilai (bounded query)
        try {
          const nQ = query(collection(db, "users", uid, "nilai"), where("ownerId", "==", uid), limit(100));
          const nSnap = await getDocs(nQ);
          const remNil = nSnap.docs.map((d) => {
            const x = d.data();
            return { id: d.id, subject: x.subject, label: x.label || "", kind: x.kind || "", score: Number(x.score) || 0, kkm: x.kkm != null ? Number(x.kkm) : undefined, date: x.date, note: x.note || "" };
          });
          if (remNil.length) {
            const locNil = store.get(K_NIL) || [];
            const mNil = byId(remNil, locNil);
            if (JSON.stringify(mNil) !== JSON.stringify(locNil)) {
              store.set(K_NIL, mNil);
              changed = true;
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, `${userPath}/nilai`);
        }

        // 4. Subkoleksi bab unggahan pengguna (customChapters)
        try {
          const cQ = query(collection(db, "users", uid, "customChapters"), where("ownerId", "==", uid), limit(30));
          const cSnap = await getDocs(cQ);
          const remChs = cSnap.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              title: x.title,
              icon: x.icon || "📄",
              tag: x.tag || "Materi unggahan",
              src: x.src || "",
              c: Array.isArray(x.cards) ? x.cards : [],
              t: Array.isArray(x.terms) ? x.terms : [],
              q: Array.isArray(x.quiz) ? x.quiz : [],
              p: Array.isArray(x.pairs) ? x.pairs : [],
              so: Array.isArray(x.sortData) && x.sortData.length ? x.sortData : null,
              e: [],
            };
          });
          if (remChs.length && window.UserCh) {
            const locChs = UserCh.load() || [];
            const mChs = byId(remChs, locChs).slice(0, 30);
            if (JSON.stringify(mChs) !== JSON.stringify(locChs)) {
              UserCh.save(mChs);
              changed = true;
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, `${userPath}/customChapters`);
        }

        if (changed) {
          oSave();
          toast("☁️ Progres dari akunmu sudah digabung");
        }
        syncing = false;
        await push(true, !!rem);
      } catch (e) {
        syncing = false;
        state = "⚠️ Gagal sinkron (cek koneksi / verifikasi akun)";
        renderHeader();
        if (/^#\/akun/.test(location.hash)) {
          const s = $("#ak-state");
          if (s) s.textContent = state;
        }
      }
    }

    /* ---------- Sinkronisasi Dorong (Push) ---------- */
    async function push(force, knownExists) {
      if (!user || !fb || !user.emailVerified || (!dirty && !force) || syncing) return;
      syncing = true;
      const { db, fsMod } = fb;
      const { doc, getDoc, setDoc, updateDoc, writeBatch, serverTimestamp } = fsMod;
      const uid = user.uid;
      const userRef = doc(db, "users", uid);
      const userPath = `users/${uid}`;

      try {
        let exists = knownExists;
        if (exists === undefined) {
          const s = await getDoc(userRef);
          exists = s.exists();
        }

        const payload = buildProgressPayload(exists ? true : null, uid, serverTimestamp);
        if (exists) {
          await updateDoc(userRef, payload);
        } else {
          await setDoc(userRef, payload);
        }

        // Simpan email terpisah di subkoleksi privat /users/{uid}/private/info
        if (user.email && user.email.length >= 3 && user.email.length <= 160) {
          const pRef = doc(db, "users", uid, "private", "info");
          try {
            const pSnap = await getDoc(pRef);
            if (pSnap.exists()) {
              await updateDoc(pRef, { email: user.email, updatedAt: serverTimestamp() });
            } else {
              await setDoc(pRef, {
                ownerId: uid,
                email: user.email,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `${userPath}/private/info`);
          }
        }

        // Sinkron subkoleksi jadwal & nilai menggunakan batch (maks 80 item terbaru)
        const jadList = (Array.isArray(store.get(K_JAD)) ? store.get(K_JAD) : []).slice(-60);
        const nilList = (Array.isArray(store.get(K_NIL)) ? store.get(K_NIL) : []).slice(-60);
        const batch = writeBatch(db);
        let ops = 0;

        for (const item of jadList) {
          if (!item || !item.id || !item.title) continue;
          const id = safeId(item.id, "");
          if (!id) continue;
          const ref = doc(db, "users", uid, "jadwal", id);
          const docData = {
            title: String(item.title).slice(0, 160),
            subject: String(item.subject || "").slice(0, 40),
            chapterId: String(item.chapterId || "").slice(0, 64),
            date: isDateStr(item.date) ? item.date : todayStr(),
            time: String(item.time || "").slice(0, 10),
            kind: String(item.kind || "").slice(0, 30),
            done: Boolean(item.done),
            note: String(item.note || "").slice(0, 400),
            updatedAt: serverTimestamp(),
          };
          const old = await getDoc(ref).catch(() => null);
          if (old && old.exists()) batch.update(ref, docData);
          else batch.set(ref, { ownerId: uid, createdAt: serverTimestamp(), ...docData });
          ops++;
        }

        for (const item of nilList) {
          if (!item || !item.id || !item.subject) continue;
          const id = safeId(item.id, "");
          if (!id) continue;
          const ref = doc(db, "users", uid, "nilai", id);
          const docData = {
            subject: String(item.subject).slice(0, 40),
            label: String(item.label || "").slice(0, 120),
            kind: String(item.kind || "").slice(0, 30),
            score: clampNum(item.score, 0, 1000, 0),
            date: isDateStr(item.date) ? item.date : todayStr(),
            note: String(item.note || "").slice(0, 400),
            updatedAt: serverTimestamp(),
          };
          if (item.kkm != null && Number.isFinite(Number(item.kkm))) {
            docData.kkm = clampNum(item.kkm, 0, 1000, 75);
          }
          const old = await getDoc(ref).catch(() => null);
          if (old && old.exists()) batch.update(ref, docData);
          else batch.set(ref, { ownerId: uid, createdAt: serverTimestamp(), ...docData });
          ops++;
        }

        if (ops > 0) await batch.commit();

        // Sinkron materi unggahan pengguna (maks 15 terbaru agar hemat kuota)
        if (window.UserCh) {
          const chs = (UserCh.load() || []).slice(0, 15);
          for (const ch of chs) {
            if (!ch || !ch.id || !ch.title) continue;
            const id = safeId(ch.id, "");
            if (!id) continue;
            try {
              const ref = doc(db, "users", uid, "customChapters", id);
              const payloadCh = {
                title: String(ch.title).slice(0, 120),
                icon: String(ch.icon || "📄").slice(0, 16),
                tag: String(ch.tag || "").slice(0, 200),
                src: String(ch.src || "").slice(0, 160),
                cards: (Array.isArray(ch.c) ? ch.c : []).slice(0, 40),
                terms: (Array.isArray(ch.t) ? ch.t : []).slice(0, 80),
                quiz: (Array.isArray(ch.q) ? ch.q : []).slice(0, 80),
                pairs: (Array.isArray(ch.p) ? ch.p : []).slice(0, 30),
                sortData: Array.isArray(ch.so) ? ch.so.slice(0, 20) : [],
                verifiedCount: clampInt(ch.verifiedCount, 0, 200, 0),
                updatedAt: serverTimestamp(),
              };
              const old = await getDoc(ref);
              if (old.exists()) await updateDoc(ref, payloadCh);
              else await setDoc(ref, { ownerId: uid, createdAt: serverTimestamp(), ...payloadCh });
            } catch (err) {
              handleFirestoreError(err, OperationType.WRITE, `${userPath}/customChapters/${id}`);
            }
          }
        }

        dirty = false;
        store.set(META, { t: Date.now(), uid });
        state = "✅ Tersinkron " + new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, userPath);
        state = "⚠️ Belum tersinkron, akan dicoba lagi nanti";
      } finally {
        syncing = false;
        renderHeader();
        if (/^#\/akun/.test(location.hash)) {
          const s = $("#ak-state");
          if (s) s.textContent = state;
        }
      }
    }

    const mark = () => {
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(() => push(), 6000);
    };
    window.addEventListener("ipseru:data-changed", mark);
    const oSave = Profile.save.bind(Profile);
    Profile.save = function () {
      oSave();
      mark();
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") push();
    });

    /* ---------- Masuk / Daftar ---------- */
    async function loginGoogle() {
      const f = await init();
      if (!f) throw new Error("Layanan akun belum tersedia.");
      const provider = new f.authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      provider.addScope("email");
      provider.addScope("profile");
      // Selalu gunakan signInWithPopup agar aman di dalam iframe preview
      await f.authMod.signInWithPopup(f.auth, provider);
    }

    const ERR = {
      "auth/invalid-email": "Format email tidak valid.",
      "auth/user-not-found": "Akun belum terdaftar. Silakan pilih Daftar akun baru.",
      "auth/wrong-password": "Kata sandi salah.",
      "auth/invalid-credential": "Email atau kata sandi salah.",
      "auth/email-already-in-use": "Email sudah terdaftar. Silakan pilih Masuk.",
      "auth/weak-password": "Kata sandi minimal 6 karakter.",
      "auth/popup-closed-by-user": "Jendela masuk Google ditutup sebelum selesai.",
      "auth/popup-blocked": "Popup diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.",
      "auth/cancelled-popup-request": "Permintaan masuk dibatalkan, silakan coba lagi.",
      "auth/network-request-failed": "Tidak ada koneksi internet.",
      "auth/operation-not-allowed": "Metode login ini belum diaktifkan di Firebase Console (Authentication → Sign-in method).",
      "auth/unauthorized-domain": "Domain ini belum diizinkan di Firebase Console (Authentication → Settings → Authorized domains).",
      "auth/too-many-requests": "Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.",
    };
    const errMsg = (e) => ERR[e && e.code] || "Gagal: " + ((e && e.message) || e);

    function renderHeader() {
      const h = $("#hdr-prof");
      if (!h) return;
      let b = $(".ak-badge");
      if (!user) {
        if (b) b.remove();
        return;
      }
      if (!b) {
        b = document.createElement("a");
        b.className = "ak-badge";
        b.href = "#/akun";
        h.parentNode.insertBefore(b, h);
      }
      b.title = state || "Akun tersambung";
      b.innerHTML =
        user.photoURL && isSafeImgUrl(user.photoURL)
          ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">`
          : "☁️";
    }

    route(/^\/akun$/, () => page());
    async function page() {
      const meta = store.get(META);
      app.innerHTML = `<div class="crumb"><a href="#/">‹ Beranda</a></div><section class="ak-card"><h1>👤 Akun IPSeru</h1><p class="jr-note">⏳ Menyiapkan layanan akun…</p></section>`;

      let ready = false;
      try {
        ready = !!(await init());
      } catch (err) {
        app.querySelector(".ak-card").innerHTML = `<h1>👤 Akun IPSeru</h1><p class="ak-err">Tidak bisa memuat layanan akun Firebase. Periksa koneksi internet, lalu muat ulang halaman.</p>
          <div class="jr-row"><button class="btn" id="ak-retry">🔄 Coba lagi</button><button class="btn ghost" id="ak-exp">⬇️ Ekspor cadangan</button></div>`;
        $("#ak-retry").onclick = () => page();
        $("#ak-exp").onclick = () => window.Jurnal && Jurnal.exportData();
        return;
      }

      if (!ready) {
        app.innerHTML = `<div class="crumb"><a href="#/">‹ Beranda</a></div><section class="ak-card"><h1>👤 Akun IPSeru</h1>
          <p>Konfigurasi akun cloud belum tersedia di lingkungan ini.</p>
          <h3>Cadangan file lokal</h3><p>Progres (XP, bab, jurnal, nilai, jadwal, TKA) tetap bisa disimpan ke file lalu dipulihkan di perangkat lain.</p>
          <div class="jr-row"><button class="btn" id="ak-exp">⬇️ Ekspor progres</button><a class="btn ghost" href="#/jurnal">📅 Buka Jurnal</a></div></section>`;
        $("#ak-exp").onclick = () => window.Jurnal && Jurnal.exportData();
        return;
      }

      if (user) {
        const photo = user.photoURL && isSafeImgUrl(user.photoURL) ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">` : `<span>👤</span>`;
        const verifyBox = !user.emailVerified
          ? `<div class="ak-verify"><b>📧 Verifikasi email diperlukan</b><p>Buka kotak masuk <b>${esc(user.email || "")}</b> lalu klik tautan verifikasi agar sinkron awan aktif.</p><div class="jr-row"><button class="btn sm" id="ak-ver-chk">✅ Saya sudah verifikasi</button><button class="btn sm ghost" id="ak-ver-send">📨 Kirim ulang email</button></div></div>`
          : "";

        app.innerHTML = `<div class="crumb"><a href="#/">‹ Beranda</a></div><section class="ak-card">
          <div class="ak-me">${photo}<div><h2>${esc(user.displayName || Profile.d.name || "Pelajar IPSeru")}</h2><small>${esc(user.email || "")}</small></div></div>
          ${verifyBox}
          <p id="ak-state">${esc(state || (meta ? "Terakhir sinkron " + new Date(meta.t).toLocaleString("id-ID") : "Siap disinkronkan"))}</p>
          <ul class="ak-what"><li>⭐ XP, level & bintang tiap bab</li><li>📅 Jurnal: streak, kalender, jadwal</li><li>📝 Nilai sekolah & analisis</li><li>📤 Materi unggahan pribadi</li><li>🎯 Riwayat Simulasi TKA & karakter</li></ul>
          <div class="jr-row"><button class="btn" id="ak-sync" ${user.emailVerified ? "" : "disabled"}>🔄 Sinkronkan sekarang</button><a class="btn ghost" href="#/jurnal">📅 Jurnal</a><button class="btn ghost" id="ak-out">Keluar</button></div>
          <hr class="ak-sep">
          <div class="jr-row"><button class="btn sm ghost" id="ak-exp">⬇️ Ekspor file cadangan</button></div>
          <p class="jr-note">Progres juga tetap tersimpan di perangkat ini. Keluar tidak menghapus data lokal.</p></section>`;

        const sBtn = $("#ak-sync");
        if (sBtn) sBtn.onclick = async () => {
          $("#ak-state").textContent = "⏳ Menyinkronkan…";
          await pull();
          const st = $("#ak-state");
          if (st) st.textContent = state;
        };
        $("#ak-exp").onclick = () => window.Jurnal && Jurnal.exportData();
        $("#ak-out").onclick = async () => {
          if (user.emailVerified) await push(true);
          await fb.authMod.signOut(fb.auth);
          toast("Kamu sudah keluar");
          page();
        };
        const vChk = $("#ak-ver-chk");
        if (vChk) vChk.onclick = async () => {
          try {
            await fb.authMod.reload(user);
            if (fb.auth.currentUser && fb.auth.currentUser.emailVerified) {
              user = fb.auth.currentUser;
              toast("Email terverifikasi! 🎉");
              await pull();
              page();
            } else {
              toast("Email belum terverifikasi. Cek inbox atau folder spam ya.");
            }
          } catch (e) {
            toast(errMsg(e));
          }
        };
        const vSend = $("#ak-ver-send");
        if (vSend) vSend.onclick = async () => {
          try {
            await fb.authMod.sendEmailVerification(user);
            toast("Email verifikasi sudah dikirim ulang 📨");
          } catch (e) {
            toast(errMsg(e));
          }
        };
        return;
      }

      app.innerHTML = `<div class="crumb"><a href="#/">‹ Beranda</a></div><section class="ak-card"><h1>👤 Masuk / Daftar</h1>
        <p>Simpan progres, jurnal, nilai, dan materi unggahanmu ke akun Google/Gmail atau email agar aman di semua perangkat.</p>
        <button class="ak-g" id="ak-g"><svg viewBox="0 0 48 48" width="20" height="20"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg> Lanjutkan dengan Google / Gmail</button>
        <div class="ak-or"><span>atau dengan email & kata sandi</span></div>
        <form class="jr-form ak-form" id="ak-f">
          <label class="wide">Email (Gmail atau email lain)<input type="email" name="e" required autocomplete="email" placeholder="nama@gmail.com"></label>
          <label class="wide">Kata sandi<input type="password" name="p" required minlength="6" autocomplete="current-password" placeholder="Minimal 6 karakter"></label>
          <button class="btn" type="submit" name="act" value="in">Masuk</button>
          <button class="btn ghost" type="submit" name="act" value="up">Daftar akun baru</button>
        </form>
        <button class="ak-link" type="button" id="ak-reset">Lupa kata sandi?</button>
        <p class="ak-err" id="ak-err" role="alert"></p>
        <hr class="ak-sep">
        <div class="jr-row"><button class="btn sm ghost" type="button" id="ak-exp">⬇️ Ekspor cadangan file</button><a class="btn sm ghost" href="#/jurnal">📅 Impor di Jurnal</a></div>
        <p class="jr-note">Kami hanya menyimpan progres belajarmu. Progres lokal akan otomatis digabung saat kamu masuk.</p></section>`;

      const err = (m) => { const e = $("#ak-err"); if (e) e.textContent = m || ""; };
      $("#ak-g").onclick = async () => {
        err("");
        const btn = $("#ak-g");
        btn.disabled = true;
        try {
          await loginGoogle();
          toast("Berhasil masuk dengan Google 🎉");
        } catch (e) {
          err(errMsg(e));
        } finally {
          btn.disabled = false;
        }
      };
      let act = "in";
      app.querySelectorAll('[name="act"]').forEach((b) => (b.onclick = () => (act = b.value)));
      $("#ak-f").onsubmit = async (e) => {
        e.preventDefault();
        err("");
        const formData = new FormData(e.target);
        const em = String(formData.get("e") || "").trim();
        const pw = String(formData.get("p") || "");
        try {
          const { auth, authMod } = fb;
          if (act === "up") {
            const cred = await authMod.createUserWithEmailAndPassword(auth, em, pw);
            if (Profile.d.name) {
              await authMod.updateProfile(cred.user, { displayName: Profile.d.name.slice(0, 80) }).catch(() => {});
            }
            await authMod.sendEmailVerification(cred.user).catch(() => {});
            toast("Akun dibuat! Cek email untuk verifikasi 🎉");
          } else {
            await authMod.signInWithEmailAndPassword(auth, em, pw);
            toast("Berhasil masuk 🎉");
          }
        } catch (x) {
          err(errMsg(x));
        }
      };
      $("#ak-reset").onclick = async () => {
        const em = app.querySelector('[name="e"]').value.trim();
        if (!em) return err("Tulis alamat email dulu, lalu ketuk Lupa kata sandi.");
        try {
          await fb.authMod.sendPasswordResetEmail(fb.auth, em);
          err("Tautan atur ulang kata sandi sudah dikirim ke emailmu.");
        } catch (x) {
          err(errMsg(x));
        }
      };
      $("#ak-exp").onclick = () => window.Jurnal && Jurnal.exportData();
    }

    // Sambung otomatis jika pernah login sebelumnya
    if (store.get(META)) setTimeout(() => init().catch(() => {}), 1500);
    window.Akun = {
      push: (force) => push(force),
      pull,
      get user() { return user; },
    };
  });
})();
