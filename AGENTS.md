# Working in this repository

Use npm ci and Node 22.12+. Run npm test for regression coverage and npm run test:e2e for production-browser workflows (run npm run assets:setup first). Keep npm run format:check passing.

Every OCR request must settle exactly once. Cancellation, replacement, timeout, and worker failure are terminal outcomes. Check AbortSignal after asynchronous loading/rendering before updating document state.

Keep user content in memory; do not add document uploads, analytics payloads, persistent document storage, or sensitive fixtures without an explicit product requirement. Preserve page provenance, corrections, and pending-page markers in exports.

Keep worker protocol types in ocrTypes.ts and pure numerical logic independently testable. Runtime model assets must match models.lock.json; never bypass a checksum failure. Qualify historical benchmark figures and distinguish synthetic tests from measured accuracy.
