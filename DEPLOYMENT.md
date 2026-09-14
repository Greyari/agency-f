# Deployment — Agency SPA

Target: **Azure Static Web Apps** `swa-agency-bt-apps` —
`https://ashy-river-0ddc1fa00.5.azurestaticapps.net`. `/api/*` diteruskan ke
`as-api-agency-bt-apps` lewat *linked backend*, jadi SPA dan API satu origin dan tidak butuh CORS.

## Alur

Push ke `production` menjalankan `.github/workflows/deploy.yml`:

1. `npm ci`
2. `npm run lint` — **dilaporkan, belum memblokir** (error lama menunggu keputusan owner Q6).
3. `npm run build` (`tsc -b` + Vite) dengan `VITE_API_URL=/api/v1` — memblokir.
4. Upload `dist/` ke Static Web App.

Pull request ke `production` berhenti setelah build: environment preview SWA tidak bisa memakai
linked backend, jadi preview tidak akan bisa memanggil API.

## Secret GitHub

| Nama | Isi |
|---|---|
| `AZURE_STATIC_WEB_APPS_API_TOKEN` | deployment token `swa-agency-bt-apps` (diisi 2026-09-14) |

Kalau token dirotasi, ambil ulang dan simpan lagi sebagai secret:

```powershell
az staticwebapp secrets list --name swa-agency-bt-apps --resource-group rg-init-bt-apps --query properties.apiKey -o tsv
```

## Routing

`public/staticwebapp.config.json` mengarahkan semua rute SPA ke `/index.html`, **kecuali**
`/api/*` dan berkas aset. Daftar `exclude` wajib dipertahankan: tanpanya aset ber-hash yang
hilang dijawab `index.html` dengan status 200, dan browser dengan `index.html` lama mendapat
halaman kosong tanpa error di console.

## Rollback

Jalankan ulang run workflow hijau sebelumnya (Actions → run → *Re-run all jobs*), atau
`git revert` commit bermasalah di `production`.
