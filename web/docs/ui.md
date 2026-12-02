# Research workspace

Use native forms, associated labels, and focusable controls. Keep one main landmark and use nav for history. Render and sanitize Markdown through src/lib/markdown.ts. Show the public plan and tool activity. Keep private reasoning and credentials out of the stream.

Display reports in a single reading column. Collapse activity by default and replace the latest step in place on the left. Update the source count beside the report title. Selecting a citation opens the source panel and focuses its excerpt. Escape closes the panel and returns focus to the citation. The desktop sidebar can collapse. On phones, the top menu opens history.

Append SSE text deltas to the plan and report. Apply the current snapshot before accepting deltas on connection or reconnection. Close the previous connection when switching runs. Mark an active report as writing, preserve unfinished drafts on failure or cancellation, and mark a report final only after citation validation.

Check refresh, failure, cancellation, and keyboard interactions.
