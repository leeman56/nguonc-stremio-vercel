# NguonC Stremio Add-on — Vercel edition

This package adapts the existing NguonC v2 add-on to Vercel Node.js Functions. It does not run a persistent server; each Stremio request is handled by `/api/index.js`.

## Deploy with GitHub + Vercel (free Hobby)

1. Extract this ZIP.
2. Create a new **private or public** GitHub repository and upload the *contents* of this folder (the `api` folder, `addon.js`, `package.json`, and `vercel.json` must be at repository root).
3. In Vercel, choose **Add New → Project**, import that repository, keep Framework Preset as **Other**, and deploy. No build command or output directory is required.
4. In Project → Settings → Environment Variables, optionally add `NGUONC_API` with value `https://phim.nguonc.com/api`, then redeploy. (The same value is already the default.)
5. After deployment, open `https://YOUR-PROJECT.vercel.app/manifest.json`. It should return the NguonC manifest JSON.
6. Install this URL in Stremio: `https://YOUR-PROJECT.vercel.app/manifest.json`.

## Test endpoints

- `/` — health/status JSON
- `/manifest.json` — Stremio manifest
- `/catalog/movie/latest.json` — latest catalog

## Important playback notes for Stremio IPA 2.1.4 / iOS 15.8.8

- HTTPS is provided by Vercel, which is suitable for remote access from iPhone.
- Direct playback is returned only when NguonC explicitly supplies a direct `.m3u8` or `.mp4` URL. Otherwise the add-on returns the episode embed as `externalUrl`; whether that external player flow works depends on the IPA build and iOS player support.
- This add-on does not proxy video bytes. Video bandwidth is served by the media host, not Vercel.
- The current Vercel adapter maps the Stremio protocol to one Node.js function. Vercel Hobby function maximum duration is 300 seconds; normal catalog/meta/stream lookups should complete well before that, but slow upstream API responses can still fail.
- Serverless memory cache is best-effort and may reset between invocations.

## Troubleshooting

- `NOT_FOUND` at `/manifest.json`: check that `api/`, `addon.js`, `package.json`, and `vercel.json` are at repository root, not one folder deeper.
- `FUNCTION_INVOCATION_TIMEOUT` or empty catalogs: check Vercel Runtime Logs and whether `https://phim.nguonc.com/api` is reachable.
- If the manifest opens in Safari but Stremio refuses it, confirm the complete URL ends in `/manifest.json`, then try reinstalling the add-on.
- A valid manifest does not prove that every NguonC API route or every embed is playable. API response formats can change.

## Environment variables

- `NGUONC_API` (optional): defaults to `https://phim.nguonc.com/api`.


## Fix release (2.1.1)

The Vercel adapter calls the SDK interface using its positional signature:
`addon.get(resource, type, id, extra)`. This avoids passing the entire request
object as the resource name.
