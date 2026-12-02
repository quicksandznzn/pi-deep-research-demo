# API

Run `pnpm check` and `pnpm test` in this directory. When a runtime contract changes, update the nearest behavioral test and run the cross-project checks from the root.

Read the owning module and its callers before editing. Keep changes small and complete. Prefer explicit types and static imports.

http.ts handles request validation, HTTP errors, and SSE. service.ts owns the run lifecycle and SQLite persistence. research.ts integrates Pi and its tools. tavily.ts handles external search and extraction.

Assign source IDs only after successful reads. Preserve collected material on cancellation and prevent late results from overwriting a terminal state. Publish only the public plan, tool progress, source excerpts, and report. Read credentials only on the server.
