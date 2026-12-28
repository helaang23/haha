/* =========================================================
   IPSeru! — 🎵 Musik Belajar & Game (36 Trek · 7 Genre + Upload Permanen)
   - 36 trek instrumental berbasis Web Audio API (100% gratis, bekerja offline):
     ☕ Santai & Lo-Fi | 🎹 Fokus & Klasik | ⚡ Energik & Arcade | 🔥 Adrenalin & LCC
     🎻 Epik & Sinematik | 🎸 Rock & Synthwave | 🌿 Nusantara & Akustik
   - Rekomendasi adaptif otomatis sesuai mode/halaman (bisa diputar sekali ketuk atau auto-switch opsional)
   - Upload musik sendiri (.mp3/.wav/.ogg/.m4a/.flac/.webm) tersimpan permanen di IndexedDB perangkat
   - Kontrol lengkap: aktif/nonaktif, putar/jeda, sebelumnya, berikutnya/skip, acak, ulangi, volume, bisu, filter genre
   ========================================================= */
(function () {
  const W = (window.APP_EXT = window.APP_EXT || []);
  const STORE_KEY = "ipseru-music";
  const DB_NAME = "ipseru-music-db";
  const DB_STORE = "tracks";
  const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

  const GENRES = [
    { id: "all", label: "Semua", icon: "🎶" },
    { id: "adrenalin", label: "Adrenalin & LCC", icon: "🔥" },
    { id: "epik", label: "Epik & Sinematik", icon: "🎻" },
    { id: "rock", label: "Rock & Synthwave", icon: "🎸" },
    { id: "energik", label: "Energik", icon: "⚡" },
    { id: "fokus", label: "Fokus", icon: "🎹" },
    { id: "santai", label: "Santai", icon: "☕" },
    { id: "nusantara", label: "Nusantara", icon: "🌿" },
  ];

  const BUILTIN_TRACKS = [
    /* --- ☕ Santai & Lo-Fi (4 trek) --- */
    {
      id: "lofi-perpus",
      title: "Lo-Fi Perpustakaan",
      icon: "☕",
      genre: "santai",
      mood: "Hangat & santai untuk baca materi",
      bpm: 72,
      dur: 128,
      ambience: "vinyl",
      ambGain: 0.04,
      filterHz: 1100,
      chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]],
      bass: [36, 33, 29, 31],
      melody: [76, 74, 72, 71, 69, 72, 74, 76, 79, 76, 74, 72],
      style: "lofi",
    },
    {
      id: "senja-santai",
      title: "Senja Santai",
      icon: "🌇",
      genre: "santai",
      mood: "Mellow & nyaman untuk review catatan",
      bpm: 78,
      dur: 124,
      ambience: "vinyl",
      ambGain: 0.03,
      filterHz: 1380,
      chords: [[50, 54, 57, 61], [47, 50, 54, 57], [43, 47, 50, 54], [45, 49, 52, 55]],
      bass: [38, 35, 31, 33],
      melody: [73, 74, 78, 76, 74, 71, 69, 73, 76, 78],
      style: "lofi",
    },
    {
      id: "malam-kafe",
      title: "Malam Di Kafe",
      icon: "🌙",
      genre: "santai",
      mood: "Beat lo-fi tipis teman begadang belajar",
      bpm: 68,
      dur: 136,
      ambience: "vinyl",
      ambGain: 0.05,
      filterHz: 980,
      chords: [[58, 62, 65, 69], [55, 58, 62, 65], [51, 55, 58, 62], [53, 57, 60, 63]],
      bass: [34, 31, 27, 29],
      melody: [74, 70, 69, 67, 70, 74, 77, 74, 72, 69],
      style: "lofi",
      drums: "soft",
    },
    {
      id: "awan-melayang",
      title: "Awan Melayang",
      icon: "☁️",
      genre: "santai",
      mood: "Pad lembut untuk menenangkan pikiran",
      bpm: 64,
      dur: 148,
      ambience: "rain",
      ambGain: 0.04,
      filterHz: 1050,
      chords: [[62, 66, 69, 73], [59, 62, 66, 69], [55, 59, 62, 66], [57, 61, 64, 67]],
      bass: [38, 35, 31, 33],
      melody: [78, 74, 73, 71, 74, 78, 81, 78, 74],
      style: "pad",
    },
    {
      id: "kopi-catatan",
      title: "Kopi & Catatan",
      icon: "📒",
      genre: "santai",
      mood: "Jazz-hop ringan cocok buat rangkum & isi jurnal belajar",
      bpm: 82,
      dur: 122,
      ambience: "vinyl",
      ambGain: 0.035,
      filterHz: 1260,
      chords: [[55, 59, 62, 66], [53, 57, 60, 64], [52, 55, 59, 62], [50, 54, 57, 60]],
      bass: [43, 41, 40, 38],
      melody: [71, 74, 78, 76, 74, 72, 69, 71, 74, 76],
      style: "lofi",
      drums: "soft",
    },

    /* --- 🎹 Fokus & Klasik (5 trek) --- */
    {
      id: "piano-fokus",
      title: "Piano Fokus",
      icon: "🎹",
      genre: "fokus",
      mood: "Lembut & minim distraksi untuk HOTS & TKA",
      bpm: 66,
      dur: 140,
      ambience: null,
      ambGain: 0,
      filterHz: 1320,
      chords: [[53, 57, 60, 64], [50, 53, 57, 60], [46, 50, 53, 57], [48, 52, 55, 58]],
      bass: [41, 38, 34, 36],
      melody: [69, 72, 74, 72, 69, 67, 65, 69, 72, 77, 74, 72],
      style: "piano",
    },
    {
      id: "pagi-tenang",
      title: "Pagi Tenang",
      icon: "🌅",
      genre: "fokus",
      mood: "Cerah & ringan untuk mulai sesi belajar",
      bpm: 84,
      dur: 118,
      ambience: null,
      ambGain: 0,
      filterHz: 1650,
      chords: [[55, 59, 62, 66], [52, 55, 59, 62], [48, 52, 55, 59], [50, 54, 57, 60]],
      bass: [43, 40, 36, 38],
      melody: [74, 76, 78, 79, 76, 74, 71, 74, 76, 79, 81, 79],
      style: "arp",
    },
    {
      id: "hujan-teh",
      title: "Hujan & Teh",
      icon: "🌧️",
      genre: "fokus",
      mood: "Rintik hujan halus untuk konsentrasi dalam",
      bpm: 62,
      dur: 150,
      ambience: "rain",
      ambGain: 0.085,
      filterHz: 940,
      chords: [[51, 55, 58, 62], [48, 51, 55, 58], [44, 48, 51, 55], [46, 50, 53, 56]],
      bass: [39, 36, 32, 34],
      melody: [70, 67, 65, 63, 67, 70, 74, 70, 67, 65],
      style: "pad",
    },
    {
      id: "simfoni-minimal",
      title: "Simfoni Minimal",
      icon: "🎻",
      genre: "fokus",
      mood: "Alunan senar rapi ala belajar di perpustakaan tua",
      bpm: 76,
      dur: 132,
      ambience: null,
      ambGain: 0,
      filterHz: 1480,
      chords: [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67], [52, 55, 59, 64]],
      bass: [45, 41, 43, 40],
      melody: [72, 76, 79, 76, 74, 72, 71, 74, 76, 72],
      style: "piano",
    },
    {
      id: "nocturne-sunyi",
      title: "Nocturne Ruang Sunyi",
      icon: "🕯️",
      genre: "fokus",
      mood: "Klasik minor elegan untuk fokus tingkat tinggi saat TKA",
      bpm: 60,
      dur: 146,
      ambience: null,
      ambGain: 0,
      filterHz: 1220,
      chords: [[50, 53, 57, 60], [46, 50, 53, 57], [48, 52, 55, 58], [45, 49, 52, 55]],
      bass: [38, 34, 36, 33],
      melody: [69, 72, 74, 77, 76, 74, 72, 70, 69, 65, 69],
      style: "piano",
    },

    /* --- ⚡ Energik & Arcade (5 trek) --- */
    {
      id: "semangat-kuis",
      title: "Semangat Kuis",
      icon: "⚡",
      genre: "energik",
      mood: "Ritme ceria penyemangat latihan soal",
      bpm: 104,
      dur: 112,
      ambience: null,
      ambGain: 0,
      filterHz: 1950,
      chords: [[57, 61, 64, 68], [54, 57, 61, 64], [50, 54, 57, 61], [52, 56, 59, 62]],
      bass: [45, 42, 38, 40],
      melody: [76, 78, 81, 80, 78, 76, 73, 76, 78, 83, 81, 76],
      style: "pulse",
      drums: "pop",
    },
    {
      id: "retro-8bit",
      title: "Retro 8-Bit Belajar",
      icon: "👾",
      genre: "energik",
      mood: "Nuansa chiptune seru untuk kuis kilat",
      bpm: 124,
      dur: 102,
      ambience: null,
      ambGain: 0,
      filterHz: 2500,
      chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
      bass: [36, 31, 33, 29],
      melody: [72, 76, 79, 84, 79, 76, 74, 79, 83, 79, 76, 74],
      style: "chiptune",
      drums: "pop",
    },
    {
      id: "groove-sintetis",
      title: "Groove Sintetis",
      icon: "🎧",
      genre: "energik",
      mood: "Synth-pop ringan bikin sesi latihan nggak ngantuk",
      bpm: 112,
      dur: 116,
      ambience: null,
      ambGain: 0,
      filterHz: 2100,
      chords: [[52, 55, 59, 62], [48, 52, 55, 59], [55, 59, 62, 66], [50, 54, 57, 62]],
      bass: [40, 36, 43, 38],
      melody: [76, 74, 71, 74, 76, 79, 78, 74, 71, 74, 76],
      style: "pulse",
      drums: "pop",
    },
    {
      id: "langkah-cepat",
      title: "Langkah Cepat",
      icon: "🏃",
      genre: "energik",
      mood: "Tempo mantap untuk putar acak & tantangan harian",
      bpm: 118,
      dur: 108,
      ambience: null,
      ambGain: 0,
      filterHz: 2200,
      chords: [[53, 57, 60, 64], [55, 59, 62, 65], [52, 55, 59, 62], [57, 60, 64, 67]],
      bass: [41, 43, 40, 45],
      melody: [77, 76, 72, 74, 79, 76, 74, 72, 69, 72, 74, 77],
      style: "arp",
      drums: "pop",
    },
    {
      id: "neon-kampus",
      title: "Neon Kampus",
      icon: "🌈",
      genre: "energik",
      mood: "Future-pop segar buat bikin mood belajar langsung naik",
      bpm: 120,
      dur: 106,
      ambience: null,
      ambGain: 0,
      filterHz: 2350,
      chords: [[62, 66, 69, 73], [59, 62, 66, 69], [55, 59, 62, 66], [57, 61, 64, 69]],
      bass: [38, 35, 31, 33],
      melody: [74, 78, 81, 83, 81, 78, 74, 76, 78, 81, 76],
      style: "pulse",
      drums: "pop",
    },

    /* --- 🔥 Adrenalin & LCC (7 trek) --- */
    {
      id: "panggung-lcc",
      title: "Panggung LCC!",
      icon: "🏆",
      genre: "adrenalin",
      mood: "Beat tegas & lead tajam memacu fokus di panggung LCC",
      bpm: 138,
      dur: 98,
      ambience: null,
      ambGain: 0,
      filterHz: 2900,
      chords: [[50, 53, 57], [46, 50, 53], [48, 52, 55], [45, 49, 52]],
      bass: [38, 34, 36, 33],
      melody: [74, 74, 77, 81, 79, 77, 76, 74, 72, 74, 77, 76],
      style: "adrenalin",
      drums: "drive",
    },
    {
      id: "detik-terakhir",
      title: "Detik Terakhir",
      icon: "⏱️",
      genre: "adrenalin",
      mood: "Tegang & cepat — serasa hitung mundur babak rebutan!",
      bpm: 146,
      dur: 92,
      ambience: null,
      ambGain: 0,
      filterHz: 3200,
      chords: [[52, 55, 59], [48, 52, 55], [50, 54, 57], [47, 51, 54]],
      bass: [40, 36, 38, 35],
      melody: [76, 79, 83, 81, 79, 76, 78, 79, 81, 78, 76, 74],
      style: "adrenalin",
      drums: "rush",
    },
    {
      id: "duel-juara",
      title: "Duel Juara",
      icon: "⚔️",
      genre: "adrenalin",
      mood: "Intens & heroik untuk Lawan Bot dan Mabar Online",
      bpm: 132,
      dur: 104,
      ambience: null,
      ambGain: 0,
      filterHz: 2700,
      chords: [[45, 48, 52], [41, 45, 48], [43, 47, 50], [40, 44, 47]],
      bass: [33, 29, 31, 28],
      melody: [69, 72, 76, 74, 72, 71, 72, 76, 79, 76, 74, 71],
      style: "adrenalin",
      drums: "drive",
    },
    {
      id: "maraton-tanpa-batas",
      title: "Maraton Tanpa Batas",
      icon: "🔥",
      genre: "adrenalin",
      mood: "Ritme tanpa jeda penambah stamina di mode Maraton",
      bpm: 140,
      dur: 100,
      ambience: null,
      ambGain: 0,
      filterHz: 2850,
      chords: [[48, 51, 55], [44, 48, 51], [46, 50, 53], [43, 47, 50]],
      bass: [36, 32, 34, 31],
      melody: [72, 75, 79, 77, 75, 74, 75, 79, 82, 79, 77, 74],
      style: "adrenalin",
      drums: "rush",
    },
    {
      id: "buzzer-rebutan",
      title: "Buzzer Rebutan!",
      icon: "🚨",
      genre: "adrenalin",
      mood: "Ultra-cepat & tajam — siap pencet tombol paling duluan!",
      bpm: 154,
      dur: 90,
      ambience: null,
      ambGain: 0,
      filterHz: 3400,
      chords: [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59]],
      bass: [33, 29, 31, 28],
      melody: [81, 84, 83, 81, 79, 81, 84, 86, 84, 81, 79, 76],
      style: "adrenalin",
      drums: "rush",
    },
    {
      id: "babak-final",
      title: "Babak Final",
      icon: "🥇",
      genre: "adrenalin",
      mood: "Atmosfer grand final memacu detak jantung sebelum skor akhir",
      bpm: 136,
      dur: 108,
      ambience: null,
      ambGain: 0,
      filterHz: 3000,
      chords: [[53, 56, 60], [49, 53, 56], [51, 55, 58], [48, 52, 55]],
      bass: [41, 37, 39, 36],
      melody: [77, 80, 84, 82, 80, 77, 75, 77, 80, 79, 77, 75],
      style: "adrenalin",
      drums: "epic",
    },
    {
      id: "mode-turbo",
      title: "Mode Turbo!",
      icon: "🚀",
      genre: "adrenalin",
      mood: "EDM kencang buat speed-run bank soal & rekor waktu",
      bpm: 150,
      dur: 94,
      ambience: null,
      ambGain: 0,
      filterHz: 3350,
      chords: [[55, 58, 62], [51, 55, 58], [53, 57, 60], [50, 54, 57]],
      bass: [43, 39, 41, 38],
      melody: [79, 82, 86, 84, 82, 79, 81, 82, 84, 82, 79, 77],
      style: "adrenalin",
      drums: "rush",
    },

    /* --- 🎻 Epik & Sinematik (5 trek) --- */
    {
      id: "overture-juara",
      title: "Overture Juara",
      icon: "👑",
      genre: "epik",
      mood: "Orkestral gagah & megah untuk pembukaan LCC & Ujian TKA",
      bpm: 102,
      dur: 124,
      ambience: null,
      ambGain: 0,
      filterHz: 2400,
      chords: [[50, 53, 57, 62], [46, 50, 53, 58], [48, 52, 55, 60], [45, 49, 52, 57]],
      bass: [38, 34, 36, 33],
      melody: [74, 77, 81, 82, 81, 79, 77, 76, 74, 77, 81],
      style: "epik",
      drums: "epic",
    },
    {
      id: "strategi-benteng",
      title: "Strategi Benteng",
      icon: "🏰",
      genre: "epik",
      mood: "Tegang terukur ala film strategi — pas buat soal HOTS susah",
      bpm: 94,
      dur: 128,
      ambience: null,
      ambGain: 0,
      filterHz: 2000,
      chords: [[45, 48, 52, 57], [43, 47, 50, 55], [41, 45, 48, 53], [40, 44, 47, 52]],
      bass: [33, 31, 29, 28],
      melody: [69, 72, 76, 74, 72, 69, 71, 72, 74, 72, 68],
      style: "epik",
      drums: "epic",
    },
    {
      id: "puncak-kemenangan",
      title: "Puncak Kemenangan",
      icon: "🏔️",
      genre: "epik",
      mood: "Triumphant & membakar semangat saat ngejar skor puncak",
      bpm: 112,
      dur: 118,
      ambience: null,
      ambGain: 0,
      filterHz: 2650,
      chords: [[55, 59, 62, 67], [52, 55, 59, 64], [48, 52, 55, 60], [50, 54, 57, 62]],
      bass: [43, 40, 36, 38],
      melody: [74, 79, 81, 83, 81, 79, 76, 79, 81, 86, 83],
      style: "epik",
      drums: "epic",
    },
    {
      id: "langkah-pahlawan",
      title: "Langkah Pahlawan",
      icon: "🛡️",
      genre: "epik",
      mood: "Drum timpani tegas bernuansa kolosal sejarah dunia",
      bpm: 108,
      dur: 120,
      ambience: null,
      ambGain: 0,
      filterHz: 2300,
      chords: [[48, 51, 55, 60], [44, 48, 51, 56], [46, 50, 53, 58], [43, 47, 50, 55]],
      bass: [36, 32, 34, 31],
      melody: [72, 75, 79, 80, 79, 77, 75, 74, 72, 75, 79],
      style: "epik",
      drums: "epic",
    },
    {
      id: "menuju-finish",
      title: "Menuju Garis Finish",
      icon: "🎯",
      genre: "epik",
      mood: "Klimaks sinematik dorong fokus sampai nomor terakhir",
      bpm: 122,
      dur: 112,
      ambience: null,
      ambGain: 0,
      filterHz: 2750,
      chords: [[52, 55, 59, 64], [48, 52, 55, 60], [50, 54, 57, 62], [47, 51, 54, 59]],
      bass: [40, 36, 38, 35],
      melody: [76, 79, 83, 84, 83, 81, 79, 78, 76, 79, 83],
      style: "epik",
      drums: "epic",
    },

    /* --- 🎸 Rock & Synthwave (4 trek) --- */
    {
      id: "gitar-fokus",
      title: "Riff Fokus!",
      icon: "🎸",
      genre: "rock",
      mood: "Rock ringan enerjik — anti ngantuk saat drill soal panjang",
      bpm: 128,
      dur: 106,
      ambience: null,
      ambGain: 0,
      filterHz: 2600,
      chords: [[45, 52, 57], [43, 50, 55], [41, 48, 53], [40, 47, 52]],
      bass: [33, 31, 29, 28],
      melody: [69, 69, 72, 74, 72, 69, 67, 69, 72, 76, 74, 72],
      style: "rock",
      drums: "rock",
    },
    {
      id: "overdrive-kuis",
      title: "Overdrive!",
      icon: "⚡",
      genre: "rock",
      mood: "Distorsi lembut bertempo cepat buat Putar Acak & duel panas",
      bpm: 142,
      dur: 98,
      ambience: null,
      ambGain: 0,
      filterHz: 3000,
      chords: [[40, 47, 52], [43, 50, 55], [45, 52, 57], [47, 54, 59]],
      bass: [28, 31, 33, 35],
      melody: [76, 79, 76, 74, 72, 74, 76, 79, 81, 79, 76, 74],
      style: "rock",
      drums: "rock",
    },
    {
      id: "synthwave-malam",
      title: "Synthwave Malam",
      icon: "🌆",
      genre: "rock",
      mood: "Retro 80-an berkilau — keren buat belajar malam & unggah materi",
      bpm: 114,
      dur: 122,
      ambience: null,
      ambGain: 0,
      filterHz: 2500,
      chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 66]],
      bass: [33, 29, 36, 31],
      melody: [72, 76, 79, 76, 74, 76, 79, 81, 79, 76, 74, 72],
      style: "synthwave",
      drums: "drive",
    },
    {
      id: "drift-kuis",
      title: "Drift Kuis",
      icon: "🏎️",
      genre: "rock",
      mood: "Arpeggio synthwave ngebut ala balapan skor tinggi!",
      bpm: 130,
      dur: 108,
      ambience: null,
      ambGain: 0,
      filterHz: 2800,
      chords: [[50, 53, 57, 60], [46, 50, 53, 57], [53, 57, 60, 64], [48, 52, 55, 58]],
      bass: [38, 34, 41, 36],
      melody: [74, 77, 81, 84, 81, 77, 74, 76, 79, 81, 79, 76],
      style: "synthwave",
      drums: "rock",
    },

    /* --- 🌿 Nusantara & Akustik (5 trek) --- */
    {
      id: "gamelan-embun",
      title: "Gamelan Embun",
      icon: "🪘",
      genre: "nusantara",
      mood: "Nuansa pentatonis slendro lembut untuk Sejarah & PPKn",
      bpm: 74,
      dur: 130,
      ambience: "rain",
      ambGain: 0.03,
      filterHz: 1950,
      chords: [[60, 62, 67], [57, 60, 64], [55, 57, 62], [60, 64, 67]],
      bass: [36, 33, 31, 36],
      melody: [72, 74, 76, 79, 76, 74, 72, 69, 72, 74, 76],
      style: "gamelan",
    },
    {
      id: "rimba-tropis",
      title: "Rimba Tropis",
      icon: "🌿",
      genre: "nusantara",
      mood: "Sejuk & akustik — cocok buat bab Geografi & ekosistem",
      bpm: 80,
      dur: 126,
      ambience: "rain",
      ambGain: 0.05,
      filterHz: 1600,
      chords: [[55, 59, 62], [52, 55, 59], [57, 60, 64], [50, 54, 57]],
      bass: [43, 40, 45, 38],
      melody: [74, 76, 79, 81, 79, 74, 71, 74, 76, 74, 71],
      style: "gamelan",
    },
    {
      id: "jejak-sejarah",
      title: "Jejak Sejarah",
      icon: "📜",
      genre: "nusantara",
      mood: "Tenang & khidmat untuk membaca peristiwa masa lalu",
      bpm: 70,
      dur: 138,
      ambience: "vinyl",
      ambGain: 0.025,
      filterHz: 1300,
      chords: [[50, 53, 57], [48, 52, 55], [46, 50, 53], [45, 49, 52]],
      bass: [38, 36, 34, 33],
      melody: [69, 72, 74, 76, 74, 72, 69, 67, 69, 72],
      style: "gamelan",
    },
    {
      id: "bintang-nusantara",
      title: "Bintang Nusantara",
      icon: "✨",
      genre: "nusantara",
      mood: "Hangat & optimis dengan petikan pentatonis cerah",
      bpm: 88,
      dur: 120,
      ambience: null,
      ambGain: 0,
      filterHz: 2050,
      chords: [[62, 64, 69], [59, 62, 66], [57, 62, 64], [62, 66, 69]],
      bass: [38, 35, 33, 38],
      melody: [74, 76, 78, 81, 78, 76, 74, 71, 74, 78, 81],
      style: "gamelan",
    },
    {
      id: "tabuh-semangat",
      title: "Tabuh Semangat!",
      icon: "🥁",
      genre: "nusantara",
      mood: "Gamelan & perkusi rancak penuh energi buat kuis IPS & PPKn!",
      bpm: 126,
      dur: 104,
      ambience: null,
      ambGain: 0,
      filterHz: 2450,
      chords: [[60, 62, 67], [55, 57, 62], [57, 60, 64], [60, 64, 67]],
      bass: [36, 31, 33, 36],
      melody: [72, 74, 76, 79, 81, 79, 76, 74, 72, 76, 79],
      style: "gamelan",
      drums: "kendang",
    },
  ];

  const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const fmtTime = (sec) => {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const genreMeta = (id) => GENRES.find((g) => g.id === id) || { id: "lokal", label: "Lokal", icon: "🎵" };

  /* ---------- IndexedDB untuk menyimpan file musik upload secara permanen ---------- */
  function openDB() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error("no_idb"));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: "id" });
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  }
  async function idbGetAll() {
    try {
      const db = await openDB();
      return await new Promise((res, rej) => {
        const tx = db.transaction(DB_STORE, "readonly");
        const rq = tx.objectStore(DB_STORE).getAll();
        rq.onsuccess = () => res(rq.result || []);
        rq.onerror = () => rej(rq.error);
      });
    } catch { return []; }
  }
  async function idbPut(rec) {
    try {
      const db = await openDB();
      await new Promise((res, rej) => {
        const tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).put(rec);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      return true;
    } catch { return false; }
  }
  async function idbDelete(id) {
    try {
      const db = await openDB();
      await new Promise((res, rej) => {
        const tx = db.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).delete(id);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    } catch {}
  }

  W.push(function (A) {
    const { store, route, toast, el: app } = A;
    const esc = (s) => U.esc(s);

    const defPrefs = {
      enabled: true,
      showMini: true,
      autoRecommend: true,
      autoSwitch: false,
      volume: 42,
      muted: false,
      shuffle: false,
      repeat: "all", // "all" | "one" | "off"
      trackId: BUILTIN_TRACKS[0].id,
      genreFilter: "all",
    };
    const prefs = Object.assign({}, defPrefs, store.get(STORE_KEY) || {});
    const savePrefs = () => store.set(STORE_KEY, prefs);

    let localTracks = []; // { id, title, icon, genre, mood, url, dur, local: true, persisted: boolean }
    const allTracks = () => BUILTIN_TRACKS.concat(localTracks);
    const filteredTracks = () => {
      const list = allTracks();
      if (!prefs.genreFilter || prefs.genreFilter === "all") return list;
      if (prefs.genreFilter === "lokal") return localTracks;
      return list.filter((t) => t.genre === prefs.genreFilter);
    };
    const curIndex = () => {
      const list = allTracks();
      const idx = list.findIndex((t) => t.id === prefs.trackId);
      return idx >= 0 ? idx : 0;
    };
    const curTrack = () => allTracks()[curIndex()] || BUILTIN_TRACKS[0];

    /* ---------- Rekomendasi adaptif per mode/halaman ---------- */
    function recommendForRoute(hashStr) {
      const h = String(hashStr || location.hash || "");
      if (/^#\/lcc\b/.test(h)) {
        return { trackId: "panggung-lcc", reason: "Mode LCC! Beat adrenalin siap bikin fokus & refleks makin tajam." };
      }
      if (/^#\/(arena|online)\b/.test(h)) {
        return { trackId: "duel-juara", reason: "Mode duel kompetitif — pas ditemani musik intens!" };
      }
      if (/^#\/(main|play)\b/.test(h)) {
        return { trackId: "buzzer-rebutan", reason: "Sedang main game! Beat cepat memacu adrenalin." };
      }
      if (/^#\/maraton\b/.test(h)) {
        return { trackId: "maraton-tanpa-batas", reason: "Mode Maraton — ritme tanpa jeda penambah stamina." };
      }
      if (/^#\/acak\b/.test(h)) {
        return { trackId: "overdrive-kuis", reason: "Putar Acak seru ditemani rock enerjik Overdrive!" };
      }
      if (/^#\/tka\/ujian\b/.test(h)) {
        return { trackId: "strategi-benteng", reason: "Ujian TKA! Nuansa sinematik fokus bantu tetap tenang & taktis." };
      }
      if (/^#\/tka\b/.test(h)) {
        return { trackId: "nocturne-sunyi", reason: "Persiapan TKA — klasik minor lembut minim distraksi." };
      }
      if (/^#\/unggah\b/.test(h)) {
        return { trackId: "synthwave-malam", reason: "Lagi unggah materi? Synthwave malam bikin suasana makin asyik." };
      }
      if (/^#\/jurnal\b/.test(h)) {
        return { trackId: "kopi-catatan", reason: "Waktu isi jurnal — cocok pakai jazz-hop santai." };
      }
      const babM = h.match(/^#\/(?:bab|materi|kuis|bank|hots)\/([\w-]+)/);
      if (babM && window.U && typeof U.ch === "function") {
        const c = U.ch(babM[1]);
        if (c) {
          if (/^#\/hots\//.test(h)) {
            return { trackId: "overture-juara", reason: `Soal HOTS ${c.title} — cocok pakai musik epik biar makin semangat.` };
          }
          if (/^#\/kuis\//.test(h)) {
            return { trackId: "tabuh-semangat", reason: `Kuis ${c.title} — ritme perkusif bikin semangat jawab!` };
          }
          if (/^(sej|sejarah|pkn|ppkn|ideo)/i.test(c.subject || "")) {
            return { trackId: "jejak-sejarah", reason: `Cocok untuk bab ${c.title} — bernuansa Nusantara khidmat.` };
          }
          if (/^geo/i.test(c.subject || "")) {
            return { trackId: "rimba-tropis", reason: `Pas menemani belajar ${c.title} bernuansa alam tropis.` };
          }
          if (/^(mtk|eko)/i.test(c.subject || "")) {
            return { trackId: "piano-fokus", reason: `Musik fokus lembut untuk materi hitung & konsep ${c.title}.` };
          }
        }
      }
      return { trackId: "lofi-perpus", reason: "Lo-Fi hangat cocok buat baca materi & jelajah IPSeru!" };
    }

    function currentRec() {
      const rec = recommendForRoute(location.hash);
      const tr = allTracks().find((x) => x.id === rec.trackId) || BUILTIN_TRACKS[0];
      return { track: tr, reason: rec.reason };
    }

    /* ---------- Audio Engine (Web Audio API + HTML5 Audio untuk file lokal) ---------- */
    let ctx = null;
    let master = null;
    let lpFilter = null;
    let noiseBuf = null;
    let ambNode = null;
    let ambGain = null;
    let loopTimer = null;
    let tickTimer = null;
    let step = 0;
    let elapsed = 0;
    let playing = false;
    let expanded = false;
    let audioEl = null;

    function ensureCtx() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain();
        lpFilter = ctx.createBiquadFilter();
        lpFilter.type = "lowpass";
        lpFilter.frequency.value = 1400;
        lpFilter.Q.value = 0.7;
        lpFilter.connect(master);
        master.connect(ctx.destination);
        // Buffer noise reusable untuk snare/hi-hat
        const len = Math.floor(ctx.sampleRate * 0.4);
        noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
        applyVolume();
      }
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      return ctx;
    }

    function applyVolume() {
      const vol = prefs.muted ? 0 : Math.min(1, Math.max(0, (Number(prefs.volume) || 0) / 100));
      if (master && ctx) master.gain.setTargetAtTime(vol * 0.46, ctx.currentTime, 0.08);
      if (audioEl) {
        audioEl.volume = vol;
        audioEl.muted = !!prefs.muted;
      }
    }

    function stopAmbience() {
      if (ambNode) { try { ambNode.stop(); ambNode.disconnect(); } catch {} ambNode = null; }
      if (ambGain) { try { ambGain.disconnect(); } catch {} ambGain = null; }
    }

    function startAmbience(kind, level) {
      stopAmbience();
      if (!kind || !level || !ctx || !master) return;
      const sampleRate = ctx.sampleRate;
      const len = sampleRate * 3;
      const buf = ctx.createBuffer(1, len, sampleRate);
      const data = buf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        if (kind === "rain") {
          lastOut = (lastOut + 0.04 * white) / 1.04;
          data[i] = lastOut * 2.4;
        } else {
          lastOut = (lastOut + 0.02 * white) / 1.02;
          const pop = Math.random() > 0.9992 ? (Math.random() - 0.5) * 0.65 : 0;
          data[i] = lastOut * 0.9 + pop;
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = kind === "rain" ? "bandpass" : "lowpass";
      filt.frequency.value = kind === "rain" ? 750 : 2200;
      filt.Q.value = kind === "rain" ? 0.5 : 0.7;
      ambGain = ctx.createGain();
      ambGain.gain.value = level;
      src.connect(filt);
      filt.connect(ambGain);
      ambGain.connect(master);
      src.start();
      ambNode = src;
    }

    function playNote(freq, dur, gainPeak, type = "triangle", delay = 0, attack = 0.04, bypassLp = false) {
      if (!ctx || !master) return;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(attack + 0.06, dur));
      osc.connect(g);
      g.connect(bypassLp ? master : lpFilter);
      osc.start(t0);
      osc.stop(t0 + dur + 0.08);
    }

    function playKick(delay = 0, gainPeak = 0.24) {
      if (!ctx || !master) return;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(145, t0);
      osc.frequency.exponentialRampToValueAtTime(42, t0 + 0.14);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
      osc.connect(g);
      g.connect(master);
      osc.start(t0);
      osc.stop(t0 + 0.2);
    }

    function playNoiseHit(delay, dur, hz, type, gainPeak) {
      if (!ctx || !master || !noiseBuf) return;
      const t0 = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = type;
      filt.frequency.value = hz;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(master);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    }

    function playDrums(kind, beatSec) {
      if (!kind) return;
      if (kind === "soft") {
        playKick(0, 0.11);
        playKick(beatSec * 2.5, 0.07);
        playNoiseHit(beatSec * 1, 0.08, 1600, "bandpass", 0.04);
        playNoiseHit(beatSec * 3, 0.08, 1600, "bandpass", 0.04);
        for (let i = 0; i < 4; i++) playNoiseHit(beatSec * (i + 0.5), 0.03, 7200, "highpass", 0.018);
      } else if (kind === "pop") {
        for (let i = 0; i < 4; i++) playKick(beatSec * i, i % 2 === 0 ? 0.16 : 0.11);
        playNoiseHit(beatSec * 1, 0.09, 2100, "bandpass", 0.065);
        playNoiseHit(beatSec * 3, 0.09, 2100, "bandpass", 0.065);
        for (let i = 0; i < 8; i++) playNoiseHit(beatSec * (i * 0.5), 0.03, 8200, "highpass", i % 2 === 1 ? 0.03 : 0.018);
      } else if (kind === "drive") {
        // Four-on-the-floor kick + crisp snare + offbeat hats
        for (let i = 0; i < 4; i++) playKick(beatSec * i, 0.24);
        playNoiseHit(beatSec * 1, 0.11, 2200, "bandpass", 0.095);
        playNoiseHit(beatSec * 3, 0.11, 2200, "bandpass", 0.095);
        for (let i = 0; i < 8; i++) playNoiseHit(beatSec * (i * 0.5), 0.04, 7800, "highpass", i % 2 === 1 ? 0.05 : 0.022);
      } else if (kind === "rush") {
        // Driving double-time pulse for "Detik Terakhir" / "Maraton" / "Buzzer Rebutan!"
        for (let i = 0; i < 4; i++) {
          playKick(beatSec * i, 0.25);
          if (i === 1 || i === 3) playKick(beatSec * (i + 0.5), 0.14);
        }
        playNoiseHit(beatSec * 1, 0.1, 2500, "bandpass", 0.105);
        playNoiseHit(beatSec * 3, 0.1, 2500, "bandpass", 0.105);
        for (let i = 0; i < 16; i++) playNoiseHit(beatSec * (i * 0.25), 0.026, 9000, "highpass", i % 4 === 2 ? 0.048 : 0.02);
      } else if (kind === "epic") {
        // Cinematic taiko / timpani booms
        playKick(0, 0.30);
        playKick(beatSec * 1.5, 0.18);
        playKick(beatSec * 2, 0.26);
        playKick(beatSec * 3, 0.22);
        playKick(beatSec * 3.5, 0.15);
        playNoiseHit(beatSec * 2, 0.18, 900, "lowpass", 0.11);
        for (let i = 0; i < 4; i++) playNoiseHit(beatSec * (i + 0.5), 0.05, 4200, "highpass", 0.022);
      } else if (kind === "rock") {
        // Punchy rock kick + snappy backbeat snare + driving 8th hats
        playKick(0, 0.26);
        playKick(beatSec * 1.5, 0.20);
        playKick(beatSec * 2, 0.24);
        playNoiseHit(beatSec * 1, 0.13, 2100, "bandpass", 0.12);
        playNoiseHit(beatSec * 3, 0.13, 2100, "bandpass", 0.12);
        for (let i = 0; i < 8; i++) playNoiseHit(beatSec * (i * 0.5), 0.045, 7600, "highpass", i % 2 === 0 ? 0.042 : 0.03);
      } else if (kind === "kendang") {
        // Upbeat syncopated Nusantara percussion
        playKick(0, 0.19);
        playKick(beatSec * 1.75, 0.14);
        playKick(beatSec * 2.5, 0.16);
        playNoiseHit(beatSec * 0.5, 0.06, 1100, "bandpass", 0.07);
        playNoiseHit(beatSec * 1, 0.08, 1750, "bandpass", 0.08);
        playNoiseHit(beatSec * 2, 0.06, 1100, "bandpass", 0.06);
        playNoiseHit(beatSec * 3, 0.08, 1750, "bandpass", 0.08);
        playNoiseHit(beatSec * 3.5, 0.05, 1400, "bandpass", 0.06);
      }
    }

    function playChord(notes, dur, style) {
      const wave = style === "pad" ? "sine"
        : style === "chiptune" ? "square"
        : (style === "adrenalin" || style === "rock" || style === "epik") ? "sawtooth"
        : style === "synthwave" ? "sawtooth"
        : "triangle";
      const spread = style === "arp" ? 0.2
        : style === "piano" ? 0.08
        : style === "gamelan" ? 0.14
        : style === "synthwave" ? 0.12
        : 0.03;
      const vol = style === "chiptune" ? 0.024
        : style === "adrenalin" ? 0.032
        : style === "rock" ? 0.036
        : style === "epik" ? 0.034
        : style === "synthwave" ? 0.026
        : style === "pad" ? 0.05
        : 0.06;
      notes.forEach((m, i) => {
        playNote(midiToFreq(m), dur, vol, wave, i * spread, (style === "adrenalin" || style === "rock") ? 0.012 : style === "epik" ? 0.18 : 0.05);
        if (style === "gamelan") {
          playNote(midiToFreq(m) * 2.01, dur * 0.55, 0.02, "sine", i * spread, 0.01);
        } else if (style === "epik") {
          playNote(midiToFreq(m) * 0.5, dur * 0.95, 0.028, "triangle", i * spread, 0.2);
        } else if (style !== "pulse" && style !== "chiptune" && style !== "adrenalin" && style !== "rock" && style !== "synthwave") {
          playNote(midiToFreq(m) * 2, dur * 0.72, 0.014, "sine", i * spread);
        }
      });
    }

    function stopTimers() {
      clearInterval(loopTimer);
      clearInterval(tickTimer);
      loopTimer = null;
      tickTimer = null;
    }
    function stopAudioEl() {
      if (audioEl) audioEl.pause();
    }

    function startSynth(track) {
      stopAudioEl();
      const ac = ensureCtx();
      if (!ac) return toast("Browser tidak mendukung audio Web Audio.");
      lpFilter.frequency.setTargetAtTime(track.filterHz || 1400, ac.currentTime, 0.18);
      startAmbience(track.ambience, track.ambGain);
      step = 0;
      const beatSec = 60 / (track.bpm || 72);
      const barMs = Math.round(beatSec * 4 * 1000);

      const triggerBar = () => {
        if (!playing) return;
        const idx = step % track.chords.length;
        const chord = track.chords[idx];
        const bass = track.bass[idx];
        const durSec = beatSec * 4.25;

        playChord(chord, track.style === "adrenalin" ? beatSec * 3.6 : durSec, track.style);
        playDrums(track.drums, beatSec);

        // Bassline
        if (track.style === "adrenalin" || track.style === "rock" || track.style === "synthwave") {
          // Pumping octave/8th-note bass
          for (let i = 0; i < 8; i++) {
            const octaveBoost = (track.style === "rock" ? (i === 7 ? 12 : 0) : (i % 2 === 1 ? 12 : 0));
            const bWave = track.style === "synthwave" ? "sawtooth" : track.style === "rock" ? "square" : "sawtooth";
            playNote(midiToFreq(bass + octaveBoost), beatSec * 0.42, track.style === "rock" ? 0.085 : (i % 2 === 0 ? 0.12 : 0.075), bWave, beatSec * i * 0.5, 0.01);
          }
        } else if (track.style === "epik") {
          playNote(midiToFreq(bass), durSec * 0.96, 0.13, "sawtooth", 0, 0.14);
          playNote(midiToFreq(bass - 12), durSec * 0.92, 0.09, "sine", 0, 0.1);
        } else if (track.style === "chiptune" || track.style === "pulse") {
          for (let i = 0; i < 4; i++) {
            playNote(midiToFreq(bass + (i % 2 === 1 ? 12 : 0)), beatSec * 0.75, 0.085, "triangle", beatSec * i, 0.015);
          }
        } else {
          playNote(midiToFreq(bass), durSec * 0.92, 0.11, "sine", 0, 0.04);
        }

        // Melodi sesuai gaya
        if (track.melody && track.melody.length) {
          const m1 = track.melody[(step * 2) % track.melody.length];
          const m2 = track.melody[(step * 2 + 1) % track.melody.length];
          const m3 = track.melody[(step * 2 + 2) % track.melody.length];
          const m4 = track.melody[(step * 2 + 3) % track.melody.length];

          if (track.style === "adrenalin") {
            playNote(midiToFreq(m1), beatSec * 0.48, 0.06, "sawtooth", 0, 0.01);
            playNote(midiToFreq(m2), beatSec * 0.48, 0.055, "square", beatSec * 0.75, 0.01);
            playNote(midiToFreq(m3), beatSec * 0.65, 0.065, "sawtooth", beatSec * 1.5, 0.01);
            playNote(midiToFreq(m4), beatSec * 0.48, 0.058, "square", beatSec * 2.5, 0.01);
            playNote(midiToFreq(m3 + 5), beatSec * 0.42, 0.045, "triangle", beatSec * 3.25, 0.01);
          } else if (track.style === "rock") {
            playNote(midiToFreq(m1), beatSec * 0.45, 0.062, "sawtooth", 0, 0.008);
            playNote(midiToFreq(m1), beatSec * 0.38, 0.048, "sawtooth", beatSec * 0.5, 0.008);
            playNote(midiToFreq(m2), beatSec * 0.62, 0.062, "sawtooth", beatSec * 1.0, 0.008);
            playNote(midiToFreq(m3), beatSec * 0.52, 0.058, "square", beatSec * 2.0, 0.008);
            playNote(midiToFreq(m4), beatSec * 0.68, 0.064, "sawtooth", beatSec * 2.75, 0.008);
          } else if (track.style === "synthwave") {
            // Sparkling 8th-note retro arpeggio + lead
            for (let i = 0; i < 8; i++) {
              const arpNote = chord[i % chord.length] + 12;
              playNote(midiToFreq(arpNote), beatSec * 0.42, 0.028, "triangle", beatSec * i * 0.5, 0.01);
            }
            playNote(midiToFreq(m1), beatSec * 1.2, 0.055, "sawtooth", 0, 0.04);
            playNote(midiToFreq(m3), beatSec * 1.4, 0.052, "sawtooth", beatSec * 2.0, 0.04);
          } else if (track.style === "epik") {
            playNote(midiToFreq(m1), beatSec * 1.7, 0.062, "sawtooth", 0.05, 0.14);
            playNote(midiToFreq(m2), beatSec * 1.1, 0.054, "triangle", beatSec * 1.75, 0.1);
            playNote(midiToFreq(m3), beatSec * 1.5, 0.064, "sawtooth", beatSec * 2.75, 0.12);
          } else if (track.style === "chiptune") {
            [m1, m2, m3, m4].forEach((n, i) => playNote(midiToFreq(n), beatSec * 0.45, 0.042, "square", beatSec * i, 0.008));
          } else if (track.style === "pulse") {
            playNote(midiToFreq(m1), beatSec * 0.85, 0.052, "triangle", 0, 0.018);
            playNote(midiToFreq(m2), beatSec * 0.75, 0.044, "sine", beatSec * 1.5, 0.018);
            playNote(midiToFreq(m3), beatSec * 0.85, 0.048, "triangle", beatSec * 2.5, 0.018);
          } else if (track.style === "gamelan") {
            [m1, m2, m3].forEach((n, i) => {
              playNote(midiToFreq(n), beatSec * 1.6, 0.052, "sine", beatSec * (i * 1.2 + 0.25), 0.008, true);
              playNote(midiToFreq(n) * 2.76, beatSec * 0.45, 0.012, "sine", beatSec * (i * 1.2 + 0.25), 0.005, true);
            });
          } else if (track.style === "arp") {
            playNote(midiToFreq(m1), beatSec * 1.4, 0.045, "sine", beatSec * 1.0);
            playNote(midiToFreq(m2), beatSec * 1.6, 0.04, "triangle", beatSec * 2.5);
          } else if (step % 2 === 0 || track.style === "piano") {
            playNote(midiToFreq(m1), beatSec * 2.2, 0.045, "sine", beatSec * 1.4);
          }
        }
        step++;
      };

      triggerBar();
      loopTimer = setInterval(triggerBar, barMs);
      tickTimer = setInterval(() => {
        if (!playing) return;
        elapsed++;
        if (elapsed >= (track.dur || 120)) onTrackEnded();
        else updateTimeUI();
      }, 1000);
    }

    function startLocal(track) {
      stopAmbience();
      if (!audioEl) {
        audioEl = new Audio();
        audioEl.onended = () => onTrackEnded();
        audioEl.ontimeupdate = () => {
          elapsed = Math.floor(audioEl.currentTime || 0);
          updateTimeUI();
        };
      }
      audioEl.src = track.url;
      applyVolume();
      audioEl.play().catch(() => {
        playing = false;
        toast("Ketuk putar sekali lagi untuk memulai musik.");
        syncUI();
      });
    }

    function onTrackEnded() {
      if (prefs.repeat === "one") { elapsed = 0; return play(); }
      const list = filteredTracks();
      const idx = list.findIndex((x) => x.id === prefs.trackId);
      if (prefs.repeat === "off" && !prefs.shuffle && idx >= list.length - 1) return pause();
      next(true);
    }

    function play() {
      if (!prefs.enabled) { prefs.enabled = true; savePrefs(); }
      stopTimers();
      const t = curTrack();
      playing = true;
      elapsed = 0;
      if (t.local) startLocal(t);
      else startSynth(t);
      syncUI();
    }

    function pause() {
      playing = false;
      stopTimers();
      stopAmbience();
      stopAudioEl();
      syncUI();
    }

    function togglePlay() { if (playing) pause(); else play(); }

    function selectTrack(id, autoPlay = true) {
      prefs.trackId = id;
      savePrefs();
      elapsed = 0;
      if (autoPlay && prefs.enabled) play();
      else syncUI();
    }

    function next(auto = false) {
      const pool = filteredTracks().length ? filteredTracks() : allTracks();
      if (!pool.length) return;
      let idx = pool.findIndex((t) => t.id === prefs.trackId);
      if (idx < 0) idx = 0;
      if (prefs.shuffle && pool.length > 1) {
        let r;
        do { r = Math.floor(Math.random() * pool.length); } while (r === idx);
        idx = r;
      } else {
        idx = (idx + 1) % pool.length;
      }
      selectTrack(pool[idx].id, auto || playing);
    }

    function prev() {
      const pool = filteredTracks().length ? filteredTracks() : allTracks();
      if (!pool.length) return;
      let idx = pool.findIndex((t) => t.id === prefs.trackId);
      if (idx < 0) idx = 0;
      idx = (idx - 1 + pool.length) % pool.length;
      selectTrack(pool[idx].id, playing);
    }

    function setGenre(g) {
      prefs.genreFilter = g;
      savePrefs();
      syncUI();
    }
    function setEnabled(on) { prefs.enabled = !!on; savePrefs(); if (!prefs.enabled) pause(); syncUI(); }
    function setVolume(v) {
      prefs.volume = Math.min(100, Math.max(0, Number(v) || 0));
      if (prefs.volume > 0 && prefs.muted) prefs.muted = false;
      savePrefs();
      applyVolume();
      syncUI();
    }
    function toggleMute() { prefs.muted = !prefs.muted; savePrefs(); applyVolume(); syncUI(); }
    function toggleShuffle() { prefs.shuffle = !prefs.shuffle; savePrefs(); syncUI(); }
    function cycleRepeat() {
      const order = ["all", "one", "off"];
      prefs.repeat = order[(order.indexOf(prefs.repeat) + 1) % order.length];
      savePrefs();
      syncUI();
    }

    async function hydrateLocalTracks() {
      const recs = await idbGetAll();
      if (!recs.length) return;
      let added = 0;
      for (const r of recs) {
        if (!r || !r.id || !r.blob || localTracks.some((t) => t.id === r.id)) continue;
        const url = URL.createObjectURL(r.blob);
        localTracks.push({
          id: r.id,
          title: String(r.title || "Musik Lokal").slice(0, 50),
          icon: "🎵",
          genre: "lokal",
          mood: "Audio lokal (tersimpan di perangkat)",
          url,
          dur: Number(r.dur) || 0,
          local: true,
          persisted: true,
        });
        added++;
      }
      if (added) syncUI();
    }

    async function addLocalFiles(fileList) {
      const added = [];
      let skippedBig = 0;
      for (const f of fileList || []) {
        if (!f || (!/\.(mp3|wav|ogg|m4a|flac|webm)$/i.test(f.name) && !/^audio\//.test(f.type || ""))) continue;
        if (f.size > MAX_AUDIO_BYTES) { skippedBig++; continue; }
        const id = "loc-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
        const title = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 50);
        const persisted = await idbPut({ id, title, blob: f, type: f.type || "audio/mpeg", createdAt: Date.now() });
        const url = URL.createObjectURL(f);
        const item = {
          id,
          title,
          icon: "🎵",
          genre: "lokal",
          mood: persisted ? "Audio lokal (tersimpan permanen di perangkat)" : "Audio lokal (sesi ini)",
          url,
          dur: 0,
          local: true,
          persisted,
        };
        localTracks.push(item);
        added.push(item);
      }
      if (added.length) {
        prefs.genreFilter = "all";
        savePrefs();
        toast(`🎵 ${added.length} lagu ditambahkan${added.some((x) => x.persisted) ? " & disimpan di perangkat" : ""}!`);
        selectTrack(added[0].id, true);
      } else if (skippedBig) {
        toast("Ukuran file audio maksimal 15 MB per lagu ya.");
      } else {
        toast("Pilih file audio (.mp3, .wav, .ogg, .m4a, .flac)");
      }
    }

    async function removeLocal(id) {
      const idx = localTracks.findIndex((t) => t.id === id);
      if (idx < 0) return;
      const [removed] = localTracks.splice(idx, 1);
      if (removed.url) URL.revokeObjectURL(removed.url);
      await idbDelete(id);
      if (prefs.trackId === id) selectTrack(BUILTIN_TRACKS[0].id, playing);
      else syncUI();
    }

    /* ---------- Mini Floating Player ---------- */
    const dock = document.createElement("aside");
    dock.className = "mu-dock";
    dock.setAttribute("aria-label", "Pemutar musik belajar");
    document.body.appendChild(dock);

    function updateTimeUI() {
      const t = curTrack();
      const dur = t.local && audioEl && isFinite(audioEl.duration) ? audioEl.duration : t.dur || 0;
      const pct = dur > 0 ? Math.min(100, (elapsed / dur) * 100) : 0;
      dock.querySelectorAll(".mu-bar > i").forEach((el) => (el.style.width = pct + "%"));
      dock.querySelectorAll("[data-mu-time]").forEach((el) => (el.textContent = `${fmtTime(elapsed)}${dur ? " / " + fmtTime(dur) : ""}`));
      document.querySelectorAll("[data-mu-sbar] > i").forEach((el) => (el.style.width = pct + "%"));
      document.querySelectorAll("[data-mu-stime]").forEach((el) => (el.textContent = `${fmtTime(elapsed)}${dur ? " / " + fmtTime(dur) : ""}`));
    }

    const repIcon = () => (prefs.repeat === "one" ? "🔂" : prefs.repeat === "off" ? "➡️" : "🔁");
    const repLabel = () => (prefs.repeat === "one" ? "Ulang 1" : prefs.repeat === "off" ? "Berhenti" : "Ulang semua");

    function genreTabsHTML(compact) {
      const list = localTracks.length ? GENRES.concat([{ id: "lokal", label: "Upload", icon: "📁" }]) : GENRES;
      return `<div class="mu-genres${compact ? " sm" : ""}">${list.map((g) => `<button type="button" data-g="${esc(g.id)}" class="${prefs.genreFilter === g.id ? "on" : ""}">${g.icon} ${esc(compact ? g.label.split(" ")[0] : g.label)}</button>`).join("")}</div>`;
    }

    function recBannerHTML(compact) {
      if (!prefs.autoRecommend) return "";
      const { track, reason } = currentRec();
      if (!track || track.id === prefs.trackId) return "";
      return `<div class="mu-rec${compact ? " sm" : ""}">
        <div><span>💡 ${compact ? "Pas di mode ini:" : "Rekomendasi mode ini:"}</span> <b>${track.icon} ${esc(track.title)}</b>${compact ? "" : `<small>${esc(reason)}</small>`}</div>
        <button type="button" class="btn sm" data-mu-rec="${esc(track.id)}">Putar</button>
      </div>`;
    }

    function renderDock() {
      if (!prefs.enabled || !prefs.showMini) { dock.hidden = true; return; }
      dock.hidden = false;
      const t = curTrack();
      const gm = genreMeta(t.genre);
      if (!expanded) {
        dock.className = "mu-dock mini";
        dock.innerHTML = `<button class="mu-fab${playing ? " on" : ""}" data-mu="expand" title="Buka playlist musik (${allTracks().length} trek)" aria-label="Buka pemutar musik">${playing ? "🎵" : "🎧"}<span>${playing ? esc(t.title.split(" ").slice(0, 2).join(" ")) : "Musik"}</span></button>
          <button class="mu-mini-pp" data-mu="pp" title="${playing ? "Jeda" : "Putar"}" aria-label="${playing ? "Jeda musik" : "Putar musik"}">${playing ? "⏸" : "▶️"}</button>`;
      } else {
        const list = filteredTracks();
        dock.className = "mu-dock open";
        dock.innerHTML = `<div class="mu-hd">
            <div><b>${t.icon} ${esc(t.title)}</b><small>${gm.icon} ${esc(gm.label)} · <span data-mu-time>${fmtTime(elapsed)}${t.dur ? " / " + fmtTime(t.dur) : ""}</span></small></div>
            <div class="mu-hd-r">
              <a href="#/pengaturan" data-mu="set" title="Pengaturan & upload musik">⚙️</a>
              <button data-mu="collapse" title="Kecilkan" aria-label="Kecilkan">▾</button>
            </div>
          </div>
          ${recBannerHTML(true)}
          <div class="mu-bar"><i></i></div>
          <div class="mu-ctl">
            <button data-mu="shuf" class="${prefs.shuffle ? "on" : ""}" title="Acak">🔀</button>
            <button data-mu="prev" title="Sebelumnya">⏮</button>
            <button data-mu="pp" class="mu-pp" title="${playing ? "Jeda" : "Putar"}">${playing ? "⏸" : "▶️"}</button>
            <button data-mu="next" title="Berikutnya / Skip">⏭</button>
            <button data-mu="rep" class="${prefs.repeat !== "off" ? "on" : ""}" title="${repLabel()}">${repIcon()}</button>
          </div>
          <div class="mu-vol">
            <button data-mu="mute" title="Bisu">${prefs.muted || !prefs.volume ? "🔇" : "🔊"}</button>
            <input type="range" min="0" max="100" value="${prefs.muted ? 0 : prefs.volume}" data-mu="vol" aria-label="Volume musik">
            <span>${prefs.muted ? 0 : prefs.volume}%</span>
          </div>
          ${genreTabsHTML(true)}
          <div class="mu-list">${list.length ? list.map((x) => `<button data-tid="${esc(x.id)}" class="${x.id === t.id ? "on" : ""}"><span>${x.icon}</span><b>${esc(x.title)}</b><small>${x.id === t.id && playing ? "♪" : genreMeta(x.genre).icon}</small></button>`).join("") : `<p class="muted small" style="margin:6px">Belum ada lagu di kategori ini.</p>`}</div>
          <label class="mu-dock-up"><input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.webm" multiple hidden data-mu="file">➕ Upload lagu sendiri (tersimpan di perangkat)</label>`;
      }
      wireControls(dock);
      updateTimeUI();
    }

    function renderSettingsInto(box) {
      if (!box) return;
      const t = curTrack();
      const gm = genreMeta(t.genre);
      const list = filteredTracks();
      box.innerHTML = `<section class="mu-set tka-card">
        <div class="mu-set-hd">
          <div><h2>🎵 Musik Latar Belajar & Game</h2><p class="muted small">${allTracks().length} trek siap putar lintas 7 genre — dari lo-fi santai sampai adrenalin LCC, epik sinematik, & rock/synthwave! Semua gratis & jalan offline.</p></div>
          <label class="mu-switch"><input type="checkbox" data-mu="enabled" ${prefs.enabled ? "checked" : ""}><span>${prefs.enabled ? "Aktif" : "Nonaktif"}</span></label>
        </div>
        ${recBannerHTML(false)}
        <div class="mu-now">
          <div class="mu-now-ic">${t.icon}</div>
          <div class="mu-now-info">
            <b>${esc(t.title)} <span class="mu-gbadge">${gm.icon} ${esc(gm.label)}</span></b>
            <small>${esc(t.mood || "")} · <span data-mu-stime>${fmtTime(elapsed)}${t.dur ? " / " + fmtTime(t.dur) : ""}</span></small>
          </div>
        </div>
        <div class="mu-bar" data-mu-sbar><i></i></div>
        <div class="mu-ctl lg">
          <button type="button" data-mu="shuf" class="${prefs.shuffle ? "on" : ""}" title="Acak">🔀 <span>Acak</span></button>
          <button type="button" data-mu="prev" title="Trek sebelumnya">⏮</button>
          <button type="button" data-mu="pp" class="mu-pp" title="${playing ? "Jeda" : "Putar"}">${playing ? "⏸ Jeda" : "▶️ Putar"}</button>
          <button type="button" data-mu="next" title="Trek berikutnya / Skip">⏭</button>
          <button type="button" data-mu="rep" class="${prefs.repeat !== "off" ? "on" : ""}" title="${repLabel()}">${repIcon()} <span>${repLabel()}</span></button>
        </div>
        <div class="mu-vol lg">
          <button type="button" data-mu="mute">${prefs.muted || !prefs.volume ? "🔇" : "🔊"}</button>
          <input type="range" min="0" max="100" value="${prefs.muted ? 0 : prefs.volume}" data-mu="vol" aria-label="Volume musik">
          <span>${prefs.muted ? 0 : prefs.volume}%</span>
        </div>
        <div class="mu-opts">
          <label class="ug-ai-opt"><input type="checkbox" data-mu="showMini" ${prefs.showMini ? "checked" : ""}> <span>Tampilkan pemutar mini mengambang di pojok kiri bawah</span></label>
          <label class="ug-ai-opt"><input type="checkbox" data-mu="autoRecommend" ${prefs.autoRecommend ? "checked" : ""}> <span>Tampilkan saran lagu sesuai mode (LCC, Duel Bot, Maraton, TKA, bab)</span></label>
          <label class="ug-ai-opt"><input type="checkbox" data-mu="autoSwitch" ${prefs.autoSwitch ? "checked" : ""}> <span>Ganti lagu otomatis saat masuk mode game (bila musik sedang diputar)</span></label>
        </div>
        <h3 style="margin:14px 0 8px">🎶 Playlist (${list.length} trek${prefs.genreFilter !== "all" ? " · " + esc(genreMeta(prefs.genreFilter).label) : ""})</h3>
        ${genreTabsHTML(false)}
        <div class="mu-pl">${list.length ? list.map((x) => {
          const xg = genreMeta(x.genre);
          return `<div class="mu-pl-it${x.id === t.id ? " on" : ""}">
            <button type="button" data-tid="${esc(x.id)}">
              <span>${x.icon}</span>
              <div><b>${esc(x.title)} <span class="mu-gbadge sm">${xg.icon} ${esc(xg.label)}</span></b><small>${esc(x.mood || "")}</small></div>
              <em>${x.id === t.id && playing ? "♪ Diputar" : x.dur ? fmtTime(x.dur) : "Putar"}</em>
            </button>
            ${x.local ? `<button type="button" class="mu-del" data-rm="${esc(x.id)}" title="Hapus lagu upload">✕</button>` : ""}
          </div>`;
        }).join("") : `<p class="muted small">Belum ada lagu di kategori ini. Tambahkan lagu sendiri lewat tombol di bawah!</p>`}</div>
        <div class="mu-upload">
          <label class="btn sm"><input type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.webm" multiple hidden data-mu="file">➕ Upload musik dari perangkat</label>
          <small class="muted">Format MP3, WAV, OGG, M4A, FLAC (maks. 15 MB/lagu). Tersimpan lokal di perangkatmu & tidak dikirim ke server.</small>
        </div>
      </section>`;
      wireControls(box);
      updateTimeUI();
    }

    function wireControls(root) {
      root.querySelectorAll("[data-mu]").forEach((el) => {
        const act = el.dataset.mu;
        if (act === "vol") { el.oninput = (e) => setVolume(e.target.value); return; }
        if (act === "enabled") { el.onchange = (e) => setEnabled(e.target.checked); return; }
        if (act === "showMini") { el.onchange = (e) => { prefs.showMini = e.target.checked; savePrefs(); syncUI(); }; return; }
        if (act === "autoRecommend") { el.onchange = (e) => { prefs.autoRecommend = e.target.checked; savePrefs(); syncUI(); }; return; }
        if (act === "autoSwitch") { el.onchange = (e) => { prefs.autoSwitch = e.target.checked; savePrefs(); syncUI(); }; return; }
        if (act === "file") { el.onchange = (e) => { addLocalFiles(e.target.files); e.target.value = ""; }; return; }
        el.onclick = () => {
          if (act === "pp") togglePlay();
          else if (act === "next") next(false);
          else if (act === "prev") prev();
          else if (act === "shuf") toggleShuffle();
          else if (act === "rep") cycleRepeat();
          else if (act === "mute") toggleMute();
          else if (act === "expand") { expanded = true; renderDock(); }
          else if (act === "collapse") { expanded = false; renderDock(); }
          else if (act === "set") { expanded = false; renderDock(); }
        };
      });
      root.querySelectorAll("[data-tid]").forEach((b) => { b.onclick = () => selectTrack(b.dataset.tid, true); });
      root.querySelectorAll("[data-rm]").forEach((b) => { b.onclick = (e) => { e.stopPropagation(); removeLocal(b.dataset.rm); }; });
      root.querySelectorAll("[data-g]").forEach((b) => { b.onclick = () => setGenre(b.dataset.g); });
      root.querySelectorAll("[data-mu-rec]").forEach((b) => {
        b.onclick = () => { selectTrack(b.dataset.muRec, true); toast(`🎵 Memutar rekomendasi: ${curTrack().title}`); };
      });
    }

    function syncUI() {
      renderDock();
      const sBox = document.querySelector("#mu-settings-slot");
      if (sBox) renderSettingsInto(sBox);
    }

    route(/^\/pengaturan$/, () => {
      app.innerHTML = `<div class="crumb"><a href="#/">‹ Beranda</a></div>
        <section class="tka-hero"><small>Preferensi Aplikasi</small><h1>⚙️ Pengaturan & Musik Belajar</h1><p>Pilih genre musik favoritmu — dari lo-fi tenang sampai musik adrenalin buat LCC & duel. Kamu juga bisa upload lagu sendiri!</p></section>
        <div id="mu-settings-slot"></div>
        <section class="tka-card"><h2>🔗 Tautan Cepat</h2><div class="jr-row"><a class="btn ghost" href="#/akun">👤 Akun & Sinkron</a><a class="btn ghost" href="#/profil">📊 Profil & Progres</a><a class="btn ghost" href="#/saran">📮 Kirim Saran</a></div></section>`;
      renderSettingsInto(app.querySelector("#mu-settings-slot"));
    });

    window.addEventListener("hashchange", () => {
      if (expanded) expanded = false;
      if (prefs.autoSwitch && playing && prefs.enabled) {
        const rec = currentRec();
        if (rec.track && rec.track.id !== prefs.trackId && !curTrack().local) {
          selectTrack(rec.track.id, true);
          toast(`🎵 Auto-musik: ${rec.track.title}`);
        }
      }
      renderDock();
    });

    renderDock();
    hydrateLocalTracks();

    window.IPSERU_MUSIC = {
      play, pause, togglePlay, next, prev, setEnabled, setVolume, setGenre,
      tracks: BUILTIN_TRACKS,
      genres: GENRES,
      recommend: currentRec,
      addLocalFiles,
      renderSettings: (el) => {
        if (!el) return;
        el.id = "mu-settings-slot";
        renderSettingsInto(el);
      },
      get playing() { return playing; },
      get prefs() { return prefs; },
      get totalTracks() { return allTracks().length; },
    };
  });
})();
