# Fonts for the Rendering Service

This folder is mounted **read-only** into the container at `/fonts`. It is
empty in the repository on purpose: **no font file is committed** (see
`.gitignore` here), and the image contains none.

## What to put here

The school's document standard is **TH SarabunPSK 16 pt**. Copy the four
styles onto the VPS, into this folder:

| File (typical name) | Style |
|---|---|
| `THSarabun.ttf` | Regular |
| `THSarabun Bold.ttf` | Bold |
| `THSarabun Italic.ttf` | Italic |
| `THSarabun BoldItalic.ttf` | Bold Italic |

Only install fonts the school has the right to use. TH SarabunPSK is one of
the 13 national fonts released by DIP/SIPA for free use; record where the
files came from, their version and their SHA-256 in
`docs/smart-documents/phase3/FONT_PROVENANCE.md` before going live.

## Checking

After `docker compose up -d`:

```bash
docker compose exec render fc-match "TH SarabunPSK"
```

It must answer with a TH SarabunPSK file, not with another family. The
service's `/health` also says `fontsReady: true` only when every font in
`RENDER_REQUIRED_FONTS` is installed.

If a font is missing the service still converts, but every result carries
the substitute in `fontFallback` and the workspace shows a warning — a
render with the wrong font is never presented as the real page.
