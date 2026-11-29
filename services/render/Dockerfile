# Class N Rendering Service — DOCX → PDF → page images.
#
# Multi-architecture by construction: the base image and every package below
# exist for linux/arm64 (Oracle Ampere A1) and linux/amd64. On the VPS,
# `docker compose build` builds for the machine it runs on; nothing here is
# architecture-specific.
#
# Contents: LibreOffice Writer (headless; it shapes Thai text with its
# bundled HarfBuzz), poppler-utils (pdftoppm / pdffonts / pdfinfo),
# fontconfig, the HarfBuzz command-line tools for diagnosing a font, and
# Node.js for the small HTTP service. No fonts are baked into the image:
# they are mounted read-only from ./fonts (see fonts/README.md).
FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    NODE_ENV=production

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui \
      libreoffice-java-common- \
      poppler-utils \
      fontconfig \
      libharfbuzz-bin \
      tini \
 && rm -rf /var/lib/apt/lists/* /usr/share/doc /usr/share/man

# fontconfig reads ONLY the mounted font directory plus the few base fonts
# LibreOffice ships; a missing document font is then reported, not papered over.
COPY fontconfig/fonts.conf /etc/fonts/local.conf

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY src ./src

# an unprivileged user with no home to write to; all work happens in /work (tmpfs)
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin render \
 && mkdir -p /work /fonts && chown render:render /work
USER render

ENV RENDER_HOST=0.0.0.0 \
    RENDER_PORT=8787 \
    RENDER_TMP_DIR=/work \
    HOME=/work

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "src/server.mjs"]
