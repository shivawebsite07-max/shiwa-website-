# ADR 0012: Photo storage on Cloudflare R2

Date: 22 Dec 2026 · Status: accepted · Tasks 1.2, 3.3
PRD: §7, AD-01

## Context
Photos use Medusa's S3 provider (`@medusajs/medusa/file-s3` 2.25.1). R2 speaks most of the S3 API, not all of it.

## Decision
1. **No ACL header** (`acl: false`, an option of the installed provider). Cloudflare lists `x-amz-acl` as unsupported.
   Whether photos are public is a setting of the bucket.
2. **Checksums only when required** in the AWS client. Its automatic CRC32 made R2 refuse uploads in 2025.
3. **`S3_PREFIX`** puts files in a folder (`dev/` on a laptop). `incoming/` stays at the top of the bucket.
4. **The dev bucket is public through its `r2.dev` address**, for test photos only. Production uses `media.<domain>`.
5. **`pnpm storage:test`** saves, opens and deletes a picture. Medusa's provider only logs a failed delete, so the
   command checks that the file is gone.

## Verified, and not
- Verified with an S3 stand-in (Adobe S3Mock) behind a proxy that refuses ACL headers, and checksum headers on uploads.
- **Not verified on real R2** (no keys in the build environment). Cloudflare's pages were read through search results
  only. Deleting several files at once always sends a CRC32 checksum; old reports say R2 refused that.
  `pnpm storage:test` uses the same call, so the first run on the owner's computer settles it.

- **Update, 23 Dec 2026:** `pnpm storage:test` passed on the real dev bucket from the owner's computer, including the
  delete, and a catalogue import put 100 photos there. (A note of 22 Dec said so too early: that run was local.)

## Alternatives
- A community R2 plugin: another dependency for what the official provider does.
- Photos through the backend from a private bucket: slower, and nothing is secret in a product photo.
