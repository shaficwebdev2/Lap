# LAP brand assets

Three source images were supplied (kept in `docs/brand-source/`, not shipped in the Docker image).
Everything under `public/` is generated from them by `docs/brand-source/build_assets.py`
(needs Python with Pillow, numpy, scipy and opencv; dev-only, not part of the app runtime).

| Source image | Generated file(s) | Used for |
|---|---|---|
| App icon (rounded tile, "LAP") | `public/icons/icon-192.png`, `icon-512.png` (rounded tile, transparent corners) | PWA install icon, purpose `any` |
| | `public/icons/icon-maskable-512.png` | PWA install icon, purpose `maskable` (artwork inside the central 80% safe circle) |
| | `public/icons/apple-touch-icon.png` | iOS Add to Home Screen |
| Emblem on dark background | `public/brand/lap-emblem.webp` (transparent, cut along the gold ring) | Company workspace top bar, platform admin sidebar and login, offline page |
| | `public/icons/favicon-32.png`, `public/favicon.ico` | Browser tab icon (emblem only: the full lockup is unreadable at 16-48px) |
| Full lockup on white (chrome "LAP" + tagline) | `public/brand/lap-logo.webp` (background keyed out) | Landing page hero, company sign-in panel. For light backgrounds only |

Notes
- Logos are WebP to keep first load small on mobile data; PWA icons and favicons stay PNG/ICO because install surfaces need them.
- The lockup is keyed against white and is meant for light surfaces. Use the emblem on dark surfaces.
- `public/brand-mark.svg` and `public/brand-wordmark.svg` (the previous marks) are no longer referenced by any page or by the service worker. Their server routes remain so already-installed copies of the app do not 404. Delete both once you are happy with the new artwork.
- Service worker cache was bumped to `lap-pwa-shell-v3` so installed copies pick up the new shell.
