// Deterministic external responses for the charging-station acceptance case.
export const question =
  "Compare installation requirements for three home EV chargers. Prioritize manufacturer documentation.";
const products = ["A", "B", "C"];
export function fixtureFetch(options?: {
  invalidFirstReport?: boolean;
}): typeof fetch {
  let turn = 0;
  return async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = (await req.json()) as Record<string, unknown>;
    if (url.hostname === "api.tavily.com") {
      if (url.pathname === "/search")
        return Response.json({
          results: products.map((title, i) => ({
            title: "Test manual " + title,
            url: "https://example.org/manual/" + i,
            content: "Manual index",
          })),
        });
      return Response.json({
        results: [
          {
            url: (body.urls as string[])[0],
            raw_content:
              "Test fixture: Have a qualified installer verify the site power supply before installation.",
          },
        ],
      });
    }
    if (url.hostname !== "api.openai.com")
      throw new Error("Unexpected host " + url.hostname);
    const text = (s: string) => ({
      type: "message",
      role: "assistant",
      id: "msg_" + turn,
      content: [{ type: "output_text", text: s }],
    });
    const tool = (name: string, args: object) => ({
      type: "function_call",
      id: "fc_" + turn,
      call_id: "call_" + turn,
      name,
      arguments: JSON.stringify(args),
    });
    let item;
    switch (++turn) {
      case 1:
        item = text(
          "Check the power requirements in each manufacturer manual.",
        );
        break;
      case 2:
        if (!JSON.stringify(body.tools).includes("search_web"))
          throw new Error("Tools missing");
        item = tool("search_web", {
          query: "home EV charger manufacturer installation manual",
        });
        break;
      case 3:
      case 4:
      case 5:
        item = tool("read_source", {
          url: "https://example.org/manual/" + (turn - 3),
        });
        break;
      case 6:
        item = text(
          options?.invalidFirstReport
            ? "All three test manuals require an on-site power check. [S1] [S9]"
            : "All three test manuals require an on-site power check. [S1] [S2] [S3]",
        );
        break;
      case 7:
        if (!options?.invalidFirstReport)
          throw new Error("Unexpected model turn");
        item = text(
          "All three test manuals require an on-site power check. [S1] [S2] [S3]",
        );
        break;
      default:
        throw new Error("Unexpected model turn");
    }
    const events = [
      { type: "response.output_item.added", output_index: 0, item },
      ...("content" in item
        ? [
            {
              type: "response.output_text.delta",
              output_index: 0,
              content_index: 0,
              delta: item.content[0].text,
            },
          ]
        : []),
      { type: "response.output_item.done", output_index: 0, item },
      {
        type: "response.completed",
        response: { id: "resp_" + turn, status: "completed", output: [item] },
      },
    ];
    return new Response(
      events
        .map(
          (e) => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n",
        )
        .join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
}
