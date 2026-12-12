# tools/

Build-time helpers. Not deployed (`.vercelignore`), not loaded by the app.

## Icons

    node tools/make-icons.mjs

Writes every file in `assets/brand/`. Because `/assets/` is served as
immutable, a changed icon needs a new file name (and the references in the
pages, `manifest.json` and `service-worker.js` updated with it).

It also draws the iOS launch screens into `assets/brand/splash/` (one per
device size in `DEVICES`, light and dark) and rewrites the
`apple-touch-startup-image` links between the `ios-launch-screens` markers
in `index.html` and every file in `pages/`. To support a new iPhone or iPad,
add its CSS size and pixel ratio to `DEVICES` and rerun. Running it again
without changes leaves every file byte-identical.

## Vendored supabase-js

`assets/vendor/supabase-js-<version>.js` is supabase-js bundled into one ES
module with no remote imports, so it is served from our origin under
`script-src 'self'` and precached by the service worker. To update it, in a
scratch folder outside the repo:

    npm init -y
    npm install @supabase/supabase-js@2 esbuild
    echo "export { createClient } from '@supabase/supabase-js';" > entry.mjs
    npx esbuild entry.mjs --bundle --format=esm --platform=browser \
      --target=es2020 --minify --outfile=supabase-js-<version>.js

Then copy it into `assets/vendor/` with a one-line licence header, delete the
old file, and change the version in `js/supabase.js` and the `PRECACHE` list
in `service-worker.js` (and bump `VERSION` there).
