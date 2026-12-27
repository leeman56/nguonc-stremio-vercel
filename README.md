# NguonC Stremio Add-on — Vercel v2.2.0

Combined implementation based on the existing Vercel project and the public `vntricky/nguonc-streamio` Space logic. It keeps Vercel Functions and adds more complete catalog, metadata, episode and stream handling.

## Features

- Catalogs: latest movies, latest series, movies, series, animation and TV shows.
- Search via NguonC `/films/search?keyword=...`.
- Pagination: Stremio `skip` is converted to NguonC pages using the observed 10 items/page API response.
- Metadata: `/film/{slug}`, poster, background, description, genres, year and series episode list.
- Streams: emits a direct `url` only when NguonC actually returns a URL ending in `.m3u8` or `.mp4`; otherwise emits `externalUrl` for an embed URL.
- Diagnostic `/health` endpoint and informative Vercel runtime logs.
- CORS for Stremio clients.

## Deploy

1. Upload the contents of this folder to the existing GitHub repository folder `nguonc-stremio-vercel/` (same level as `api/`, `addon.js`, `package.json`, `vercel.json`).
2. Commit changes and wait for Vercel deployment.
3. Keep Vercel Root Directory set to `nguonc-stremio-vercel` if the files remain in that subfolder.
4. No environment variable is required for the default API URL. Optional variables are documented in `.env.example`.

## Test URLs

- `/health`
- `/manifest.json`
- `/catalog/movie/latest.json`
- `/catalog/series/latest-series.json`
- `/catalog/movie/movies.json`
- `/catalog/series/series.json`

## Important: NguonC HTTP 403

The earlier Vercel logs showed NguonC returning HTTP 403 to requests originating from Vercel, while a browser on the user's PC could retrieve the API. This is an upstream access restriction, not a Stremio catalog-format issue. This release improves logging and request handling but cannot guarantee removal of a provider-side 403. Do not use header spoofing, rotating proxies, or an unapproved relay to bypass provider restrictions. If NguonC requires an API key or allowlisted server IP, obtain the credential/permission from NguonC and configure only the header they specify using `NGUONC_AUTH_HEADER` and `NGUONC_AUTH_VALUE`.

## Direct playback and iOS

The add-on returns HLS/MP4 direct streams only if the API supplies a real direct media URL. The code does not scrape player pages, decrypt tokens, bypass DRM, or transform embed pages into direct streams. Embed URLs are returned as Stremio `externalUrl`; whether the Stremio IPA 2.1.4 on iOS 15.8.8 can open a particular embed depends on that embed provider and the app's external-browser/player handling. The source repository used an iframe wrapper; this project deliberately avoids proxying arbitrary iframe pages because of provider restrictions and security concerns.

## Notes

- The API sample showed `items_per_page: 10`; pagination uses that observed value. If NguonC changes it, update `PAGE_SIZE` in `addon.js`.
- The animation and TV-show endpoints are retained from the previous Vercel code and should be treated as experimental until verified against the live API.
- A successful Vercel deployment does not prove NguonC API access. Check Function logs for `HTTP 403`, timeout, or invalid JSON.
