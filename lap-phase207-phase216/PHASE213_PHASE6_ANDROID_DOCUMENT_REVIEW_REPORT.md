# Phase 213 — Phase 6 Android-Friendly Document Review

## Changes

- Added a bounded PDF page-rendering service using `pdfinfo` and `pdftoppm` from the existing Docker `poppler-utils` package. It renders one requested page at a time, caps PDFs at 100 pages, caps each PNG at 8 MiB, applies subprocess timeouts, verifies original SHA-256 and byte size, and cleans temporary files.
- Added a private `platform_demo_document_page_previews` table scoped to workspace, document and consent. Page images are stored in the existing private demo document bucket; signed URLs expire after 60 seconds and derivative objects expire after 15 minutes.
- Added `GET .../documents/:id/pages?page=n`. It returns a short-lived page image for PDFs/images and a short-lived original-file link for other accepted formats. It does not expose storage keys.
- Added worker cleanup of expired page-image objects before deleting their metadata rows. Cleanup failures are isolated as maintenance warnings and do not block job claiming.
- Replaced the sandboxed PDF iframe with a responsive page viewer, previous/next navigation, zoom, rotate and evidence-page jump controls.
- Replaced raw JSON display for extracted field values with readable text and added a real correction dialog with decision reason and optional evidence note. Added a distinct “Not on document” human decision.

## Verification

- PDF rendering tests use controlled `pdfinfo`/`pdftoppm` stubs and verify page selection, invalid input and page-count limits.
- Document API tests verify consent scope, original hash validation, private upload, 60-second signed URL, page bounds and audit recording.
- Worker tests verify expired page-image storage objects are removed before metadata.
- Full suite and syntax checks are pending final package verification.
- Live Android browser, real PDF, image, OCR and storage lifecycle acceptance remain unperformed.
