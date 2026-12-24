# PulseEngine — Procedural Engine Sound Lab

Dokumen konteks untuk project aplikasi web **PulseEngine**: simulator dan generator suara mesin kendaraan 4-tak secara prosedural (100% Web Audio API tanpa file rekaman audio). Project ini berfungsi sebagai eksperimen mandiri sekaligus modul audio internal yang nantinya dapat diintegrasikan langsung ke game web berbasis Three.js / browser.

---

## 1. Tujuan Project

- Mensintesis suara mesin kendaraan yang responsif, organik, dan ringan langsung di browser.
- Mendukung konfigurasi **1, 2, 3, dan 4 silinder** beserta variasi sudut kruk as (_crankshaft_) dan _firing interval_ umum di kendaraan nyata.
- Menghubungkan audio langsung ke fisika **drivetrain** sederhana (gas, kopling dengan _bite point_, transmisi N–6, _stall_, _engine braking_, dan _rev limiter_).
- Menyediakan format preset JSON agar racikan suara bisa diekspor dan dipakai ulang di game.

---

## 2. Tech Stack & Arsitektur Folder

- **Frontend**: Vite + React + TypeScript + Tailwind CSS.
- **Audio**: Web Audio API murni (tanpa dependensi library audio pihak ketiga).
- **Prinsip Performa**:
  - State fisika berjalan di luar siklus render React (`useRef` / class engine) pada loop `requestAnimationFrame` agar UI tidak re-render 60 kali/detik.
  - Inti penjadwal dan pembangkit pulsa disiapkan agar mudah dipindahkan ke **`AudioWorklet`** (penting untuk mesin 4 silinder putaran tinggi, misal 15.000 RPM ≈ 500 ledakan/detik atau tiap 2 ms).

```text
pulse-engine/
├── src/
│   ├── engine/              # Murni TypeScript, nol dependensi React
│   │   ├── presets.ts       # Definisi 1/2/3/4 silinder, sudut, rasio gigi
│   │   ├── physics.ts       # Hitungan RPM, gas, kopling, gigi, inersia, stall
│   │   ├── audioEngine.ts   # Web Audio graph, filter, exhaust, limiter
│   │   ├── scheduler.ts     # Lookahead (v1) -> migrasi ke AudioWorklet
│   │   └── worklet/         # (Tahap lanjutan) AudioWorkletProcessor
│   ├── hooks/
│   │   └── useEngineLoop.ts # Jembatan physics loop (rAF) ke UI
│   ├── components/
│   │   ├── Tachometer.tsx   # Dial RPM + indikator gigi & rev limiter
│   │   ├── FiringWheel.tsx  # Diagram siklus 720 derajat real-time
│   │   ├── Pedals.tsx       # Visual bar & kontrol gas, kopling, rem
│   │   ├── TuningPanel.tsx  # Slider knalpot, idle lope, header delay
│   │   └── PresetBar.tsx    # Pilih jumlah silinder & sudut mesin
│   ├── App.tsx
│   └── main.tsx
├── CONTEXT.md
└── package.json
```

---

## 3. Konfigurasi Mesin (Siklus 4-Tak 720°)

Karakter suara mesin ditentukan oleh jumlah silinder, **jarak antar ledakan (_firing interval_)**, serta perbedaan panjang pipa knalpot (_exhaust bank delay_).

| Silinder | Konfigurasi / Sudut        | Interval 720°               | Karakter & Contoh Nyata                                                                 |
| :------- | :------------------------- | :-------------------------- | :-------------------------------------------------------------------------------------- |
| **1**    | Single                     | `720°`                      | Dentuman terpisah, _brap-brap_. Motor bebek/matic, Duke 390, Royal Enfield Classic 350. |
| **2**    | 45° V-Twin (single-pin)    | `315° - 405°`               | _Dug-dug... dug-dug..._ khas Harley Big Twin / Sportster.                               |
| **2**    | 60° V-Twin (single-pin)    | `300° - 420°`               | Lebih rapat tapi tetap timpang. Aprilia RSV1000 / Tuono V2.                             |
| **2**    | 90° V-Twin / L-Twin        | `270° - 450°`               | Nggelegar berirama. Ducati Monster, Suzuki SV650, Moto Guzzi.                           |
| **2**    | Inline-2 180°              | `180° - 540°`               | Pincang khas sport 250cc. Ninja 250, CBR500R, MT-03.                                    |
| **2**    | Inline-2 270°              | `270° - 450°`               | Ritme sama dengan 90° V-Twin. MT-07, Rebel 1100, Interceptor 650.                       |
| **2**    | Inline-2 360°              | `360° - 360°`               | Rata, lembut klasik. Kawasaki W800, Bonneville lawas.                                   |
| **2**    | Boxer-2 (Flat-Twin 180°)   | `360° - 360°`               | Rata dan dalam, piston berlawanan arah. BMW R1250GS, R nineT.                           |
| **3**    | Inline-3 120° (Even)       | `240° - 240° - 240°`        | Parau + melengking unik. Triumph Street Triple, MT-09, GR Yaris.                        |
| **3**    | Inline-3 T-Plane           | `180° - 270° - 270°`        | Kasar di RPM bawah, teriak di atas. Tiger 900.                                          |
| **3**    | Inline-3 180° Klasik       | `180° - 180° - 360°`        | Berdenyut berat ala motor Eropa lawas. Laverda Jota 1000.                               |
| **4**    | Inline-4 Flat-Plane (180°) | `180° - 180° - 180° - 180°` | Halus lalu _screamer_. ZX-25R, ZX-6R, CBR600RR, mobil I4 harian.                        |
| **4**    | Inline-4 Crossplane (90°)  | `270° - 180° - 90° - 180°`  | Nggreng dalam ala V4. Yamaha R1 / MT-10.                                                |
| **4**    | 90° V4 (180° crank)        | `180° - 90° - 180° - 270°`  | Ritme siklis sama dengan CP4 (beda resonansi knalpot). Honda VFR800.                    |
| **4**    | 90° V4 Twin-Pulse          | `90° - 200° - 90° - 340°`   | Ledakan berpasangan (70° pin offset). Ducati Panigale V4.                               |
| **4**    | Boxer-4 (Flat-4)           | `180° - 180° - 180° - 180°` | Interval rata; _rumble_ khas Subaru EJ muncul dari _unequal-length header_.             |

---

## 4. Scope Fitur Drivetrain & Fisika

- **Gas (Throttle 0–100%)**:
  - Mengatur bukaan udara, beban/kekerasan ledakan, dan warna suara _intake_.
  - Gas dibuka di RPM rendah terdengar berat/ngebas; RPM tinggi tanpa gas (_engine brake_) terdengar lebih tipis dan mendesis.
- **Kopling (Clutch 0–100% + Bite Point)**:
  - Ditekan penuh: RPM bebas naik ringan (hanya melawan inersia _flywheel_).
  - Setengah kopling (_bite point_ ±30–60%): torsi mulai memutar roda virtual, RPM tertahan beban.
  - Dilepas kasar di gigi 1 saat RPM terlalu rendah: **mesin mati (_stall_)**, perlu starter ulang.
- **Transmisi / Gearbox (`N - 1 - 2 - 3 - 4 - 5 - 6`)**:
  - Setiap preset punya tabel rasio gigi, _final drive_, dan ukuran ban sederhana.
  - Naik gigi menurunkan RPM sesuai rasio baru; turun gigi menaikkan RPM + efek _engine braking_.
  - Toggle **Quickshifter** (opsional): _ignition cut_ 50–80 ms saat naik gigi tanpa kopling.
- **Blayer / Blip & Rev-Match**:
  - Aksi **Blip** instan: sentak throttle ke ~75% selama 100–180 ms lalu lepas.
  - Toggle **Auto-Blip Rev-Match** saat _downshift_.
- **Rev Limiter (Hard Cut / Soft Cut)**:
  - Pemutusan pengapian cepat saat RPM menyentuh redline dengan jeda yang dapat disesuaikan per konfigurasi silinder.
- **Decel Pop / Backfire**:
  - Lepas gas mendadak dari di atas ~45% redline memicu letupan noise acak di knalpot.

---

## 5. Arsitektur Sintesis Audio

- **Core Combustion Pulse**: Osilator sub-bass (_pitch drop_) + _filtered noise_ (_exhaust chuff/bark_) + gelombang harmonik pendek untuk tekstur serak.
- **Exhaust Bus**: _Comb resonator_ (`DelayNode` + feedback), EQ multi-band, `WaveShaperNode` (saturasi lembut), _lowpass filter_, dan `DynamicsCompressorNode` (limiter).
- **Unequal Header / Bank Delay (0–12 ms)**: `DelayNode` terpisah untuk bank silinder kiri dan kanan agar karakter _Boxer rumble_ atau _V-engine_ terasa nyata.
- **Per-Cylinder Micro Variance**: Variasi acak ±1–2% pada volume, nada resonansi, dan timing tiap silinder agar tidak terdengar seperti metronom.
- **Lapisan Tambahan**:
  - _Intake / airbox roar_ (_filtered noise_ yang mengikuti bukaan gas).
  - _Valvetrain / timing chain tick_ halus saat idle.
  - _Transmission whine_ tipis saat gigi masuk & kecepatan roda naik.
  - Bunyi _"clack"_ mekanis pendek saat masuk gigi 1 dari Netral.
  - Urutan starter elektrik + batuk pembakaran awal.

---

## 6. Kontrol & Antarmuka (UI)

Gaya visual: instrumen audio industrial yang tenang (latar netral hangat, satu warna aksen vermilion, tipografi angka _tabular-nums_, tanpa efek glow/neon).

### Kontrol Keyboard Default

- `W` / `Spasi` — Gas (tahan)
- `Shift` — Kopling (tahan)
- `E` / `Panah Atas` — Naik gigi
- `Q` / `Panah Bawah` — Turun gigi
- `B` — Blayer / Blip instan
- `S` — Starter / Matikan mesin
- `R` — Toggle Auto-Blip Rev-Match

### Komponen Utama UI

- **Header & Ignition**: Status mesin (Mati / Starter / Menyala / Stall) & tombol starter.
- **Instrument Deck**: Tachometer RPM, indikator gigi aktif, speedometer virtual, visualizer gelombang audio, bar Throttle & Clutch (lengkap dengan penanda _bite point_).
- **Firing Wheel (720°)**: Diagram melingkar interaktif yang memperlihatkan sudut dan nyala pengapian tiap silinder secara real-time.
- **Tuning Panel**: Pilihan silinder & sudut, preset knalpot, slider _idle lope_, bass, resonansi pipa, _unequal header delay_, _drive/roughness_, volume intake, jenis rev limiter, serta toggle _decel pop_.
- **Preset I/O**: Tombol Export / Import konfigurasi ke JSON untuk dipakai di game.

---

## 7. Peta Jalan Pengerjaan

1. **Tahap 1 — Fondasi & Drivetrain (MVP Lokal)**
   - Scaffold Vite + React + TS + Tailwind.
   - Migrasi logika sintesis V-Twin awal ke `src/engine/`.
   - Implementasi `physics.ts` (gas, kopling + _bite point_ + _stall_, gigi N–6, rev limiter, blip) dan mapping keyboard.
2. **Tahap 2 — Multi-Silinder & Karakter Suara**
   - Tambah seluruh tabel preset 1/2/3/4 silinder dan sudut umumnya.
   - Tambah _unequal header delay_, lapisan _intake_, _decel pop_, _quickshift cut_, dan _clack_ perpindahan gigi.
3. **Tahap 3 — Optimasi AudioWorklet & Polish**
   - Pindahkan inti pembangkit pulsa ke `AudioWorkletProcessor` agar stabil di 4 silinder RPM tinggi.
   - Tambah fitur Export / Import Preset JSON dan rapikan UI.
