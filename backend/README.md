# MoodBooster Ground — Backend + Frontend (Local)

Backend lokal (Node.js + Express + SQLite) untuk sistem Back Office
MoodBooster Ground, sudah terhubung ke 10 halaman frontend yang sudah dibuat
(Owner Dashboard, Project Tracker, Weekly Reports, Marketing, Finance,
General Manager, Notifications, Calendar, Settings, Login, Register).

## Struktur folder

```
moodboosterground/
├── backend/
│   ├── server.js          <- entry point
│   ├── package.json
│   ├── .env.example
│   ├── db/
│   │   ├── schema.sql      <- struktur semua tabel
│   │   ├── index.js        <- koneksi database
│   │   └── seed.js         <- isi awal KPI (dari KPI_Breakdown_MBG_Cafe.xlsx)
│   ├── middleware/
│   │   └── auth.js
│   └── routes/
│       ├── auth.js         <- register, login
│       ├── kpi.js          <- KPI per role
│       ├── tasks.js        <- Master Project Tracker
│       ├── reports.js      <- Weekly Reports (Draft→Submitted→Approved)
│       └── notifications.js
└── frontend/
    ├── login.html
    ├── register.html
    ├── owner-dashboard.html
    ├── project-tracker.html
    ├── weekly-reports.html
    ├── marketing.html
    ├── finance.html
    ├── gm.html
    ├── notifications.html
    ├── calendar.html
    └── settings.html
```

## 1. Yang perlu di-install di komputer kamu

- **Node.js** versi 18 ke atas. Cek dengan `node -v`. Kalau belum ada, download di
  https://nodejs.org (pilih versi LTS).

## 2. Langkah instalasi

Buka terminal / command prompt, masuk ke folder `backend`, lalu jalankan:

```bash
cd moodboosterground/backend
npm install
```

Ini akan mengunduh semua library yang dipakai: express, better-sqlite3,
bcryptjs, jsonwebtoken, cors, dotenv.

Lalu buat file konfigurasi:

```bash
cp .env.example .env
```

Buka file `.env` dan ganti `JWT_SECRET` dengan teks acak apa saja
(minimal 20 karakter), misalnya:

```
PORT=4000
JWT_SECRET=mbg-2026-rahasia-jangan-disebar-xyz123
```

## 3. Isi data KPI awal (sekali saja)

```bash
npm run seed
```

Ini akan membuat file database `moodboosterground.db` (otomatis, tidak perlu
install database terpisah) dan mengisi tabel `kpi_definitions` dengan seluruh
KPI dari file Excel kamu (General Manager, Finance, Marketing — lengkap
dengan bobot dan target). Angka bulanannya masih kosong; itu memang akan
diisi manual lewat form di web, sesuai keputusan kita sebelumnya.

## 4. Jalankan server

```bash
npm start
```

Kalau berhasil akan muncul:

```
MoodBooster Ground backend running at http://localhost:4000
```

Buka browser ke **http://localhost:4000/login.html** — dari sini backend dan
frontend sudah jalan bareng di satu alamat yang sama (tidak perlu buka file
HTML secara terpisah).

## 5. Membuat akun pertama kali

1. Buka `http://localhost:4000/register.html`
2. Pilih role **Owner** untuk akun admin pertama (hanya boleh 1 akun Owner
   di seluruh sistem — kalau dicoba lagi akan ditolak otomatis oleh server)
3. Untuk 3 staf lainnya, masing-masing buka halaman yang sama dan daftar
   dengan role **General Manager**, **Finance**, atau **Marketing** —
   role-role ini boleh punya lebih dari satu akun
4. Setelah daftar, otomatis login dan token tersimpan di browser masing-masing

## 6. Cara kerja koneksi frontend ↔ backend

- Semua request dari halaman HTML memakai `fetch()` ke alamat relatif
  `/api/...` (contoh: `/api/auth/login`, `/api/kpi/finance`) — karena
  frontend di-serve dari server yang sama, tidak perlu setting CORS/domain.
- Token login disimpan di `localStorage` browser (`mbg_token`), dipakai
  otomatis di setiap request lewat header `Authorization: Bearer <token>`.
- Saat ini **login.html** dan **register.html** sudah tersambung penuh ke
  backend. Halaman dashboard lain masih pakai data contoh (dummy) di
  dalam `<script>`-nya — supaya tampilannya tetap enak dilihat duluan.
  Saya bisa lanjutkan menyambungkan satu-satu (Owner Dashboard, KPI form
  input manual, Project Tracker, dst) di sesi berikutnya kalau kamu mau.

## 7. Ringkasan API yang tersedia

| Method | Endpoint                          | Keterangan                                   |
|--------|------------------------------------|-----------------------------------------------|
| POST   | `/api/auth/register`               | Daftar akun baru (name, email, password, role) |
| POST   | `/api/auth/login`                  | Login, dapat token                            |
| GET    | `/api/auth/me`                     | Cek user dari token                           |
| GET    | `/api/kpi/:role?period=2025-07`    | Ambil KPI + nilai bulanan                     |
| POST   | `/api/kpi/:role/monthly`           | Isi/ubah nilai KPI bulanan secara manual       |
| GET    | `/api/tasks`                       | Daftar task (Project Tracker)                 |
| POST   | `/api/tasks`                       | Buat task baru                                |
| PATCH  | `/api/tasks/:id`                   | Update status/progress task                   |
| GET    | `/api/reports`                     | Daftar weekly report                          |
| POST   | `/api/reports`                     | Buat report baru (status: draft)              |
| PATCH  | `/api/reports/:id/submit`          | Submit report (draft → submitted)             |
| PATCH  | `/api/reports/:id/decision`        | Owner: approve / reject / request_revision    |
| GET    | `/api/notifications`               | Daftar notifikasi milik user                  |

Role yang berlaku: `owner`, `general_manager`, `finance`, `marketing`.

## 8. Kalau nanti mau online (bukan cuma di komputer sendiri)

Backend ini bisa di-deploy ke layanan gratis seperti **Railway** atau
**Render** (untuk backend + database SQLite-nya), lalu frontend bisa
di-host di **Netlify** atau **Vercel**. Ini langkah terpisah — tanya saja
kalau sudah siap ke tahap itu.
