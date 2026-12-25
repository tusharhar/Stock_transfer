# Dealer Stock Transfer Portal

Static site (GitHub Pages). Dealers log in with their **dealer code / parent name / RM** and a **PIN**.
Each dealer's data in `data.json` is encrypted (AES-256-GCM, key from PBKDF2-SHA256, 310,000 rounds) with that dealer's own PIN, so the public file cannot be read without it.

## Daily update (RM office)
1. Open `admin.html` on the site (e.g. `https://<user>.github.io/<repo>/admin.html`).
2. Upload the day's **PB_VS_STOCK_REPORT .xlsb** (or the Matrix Tool .xlsx).
3. Upload the **PIN list** Excel (kept privately – never in this repo).
4. Click **Build data.json** – it downloads.
5. In GitHub: **Add file → Upload files** → drop `data.json` → **Commit changes**. Live in 1–2 minutes.

## Logic (same as the Excel Matrix Tool)
- Parent-level netting (all outlets of a group count as one dealer – no same-parent transfers).
- Exact variant + colour match.
- Free stock = unallotted cars beyond the group's own pending bookings; need = bookings beyond own stock (incl. in-transit).
- Matched within the same area first (Bangalore / AOH / AOM / Mysore), then across areas.
- Oldest, in-yard stock is sent first; paid and oldest bookings are served first.

## Files
`index.html` + `app.js` (portal) · `admin.html` + `admin.js` (publisher) · `engine.js` (logic + encryption) · `defaults.js` (dealer list) · `xlsx.full.min.js` (SheetJS 0.18.5, Excel reader) · `data.json` (encrypted data).

**Never commit the PIN list.**
