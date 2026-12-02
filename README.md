# Pi Deep Research Demo

A local research app built with React, Vite, Node.js, and Pi Agent Core 1.7.0. The agent drafts a plan, searches the web with Tavily, reads source pages, and streams a cited report. SQLite stores run history and source excerpts in `api/data/research.sqlite`.

## Run locally

Use Node.js 22.19 or later and pnpm 10.15. From the project directory, install dependencies and create the local configuration file:

```sh
cd ~/Downloads/pi-deep-research-demo
pnpm install --frozen-lockfile
cp -n api/.env.example api/.env
```

Set the model credentials in `api/.env`:
- `OPENAI_API_KEY` authenticates requests to the configured endpoint.
- `OPENAI_MODEL` selects the model ID. The default is `gpt-4.1-mini`.
- `OPENAI_BASE_URL` is the API root, including the version path. The default is `https://api.openai.com/v1`. For Agent Harness, enter its gateway URL and model ID in the same fields.

Save the Tavily key as a single line in `api/.tavily-key`. This local file is excluded from version control. Restrict its permissions with `chmod 600 api/.tavily-key`.

```sh
pnpm dev
```

Open [Pi Research](http://127.0.0.1:5178/). The API listens on port 4318. Both services bind to localhost for single-user access. Restart after changing the API code or credentials.

## Try a research run

Select the home EV charger example and start research. The activity row shows the latest step. Expand it to read the plan and search log. Follow the report as it streams, then select a citation to inspect the excerpt and original page. Refreshing or reconnecting restores the current snapshot before new text arrives.

Each run allows three searches and times out after five minutes. The server checks that citation IDs refer to sources read during the run. Compare each claim with its excerpt to assess the evidence. Stopping a run preserves its draft and collected sources. Restarting the service marks interrupted runs as stopped.

## Verify

```sh
pnpm check
pnpm test
pnpm build
```

The tests run the Pi tool loop against simulated OpenAI and Tavily responses with fictional charger manuals. They cover citations, cancellation, streaming, and persistence. Live research requires network access and valid credentials.
