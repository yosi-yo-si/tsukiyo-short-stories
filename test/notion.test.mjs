import test from "node:test";
import assert from "node:assert/strict";
import { notionClient } from "../scripts/notion.mjs";
import { markPublished } from "../scripts/mark-published.mjs";

const config = { notionDataSourceId: "source", publishTarget: "月夜の短編集", publicBaseUrl: "https://example.org" };

test("429 respects Retry-After and concurrent calls remain spaced", async () => {
  const waits = [];
  const responses = [
    new Response("{}", { status: 429, headers: { "Retry-After": "3" } }),
    Response.json({ ok: true }), Response.json({})
  ];
  const send = notionClient({ config, request: async () => responses.shift(), wait: ms => waits.push(ms) });
  const [result] = await Promise.all([send("first"), send("second")]);
  assert.equal(result.ok, true);
  assert.deepEqual(waits, [3000, 350]);
});

test("5xx retries stop after five delays and 400 fails immediately", async () => {
  for (const status of [503, 400]) {
    const waits = [];
    const send = notionClient({ config, request: async () => new Response("{}", { status }), wait: ms => waits.push(ms) });
    await assert.rejects(send("page"), new RegExp(String(status)));
    assert.deepEqual(waits, status === 503 ? [1000, 2000, 4000, 8000, 16000] : []);
  }
});

test("only deployed, unchanged pages in the approved query are patched across cursors", async () => {
  const calls = [];
  const stories = ["absent", "edited", "ready"].map(id => ({
    notionPageId: id, title: id, path: id, notionLastEditedTime: "2026-01-01"
  }));
  await markPublished(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push([init.method, url, body]);
    if (init.method === "PATCH") return {};
    if (!body.start_cursor) return {
      results: [{ id: "unknown" }, { id: "edited", last_edited_time: "2026-01-02" }],
      has_more: true, next_cursor: "next"
    };
    return { results: [{ id: "ready", last_edited_time: "2026-01-01" }] };
  }, config, stories);
  const query = "https://api.notion.com/v1/data_sources/source/query";
  const filter = { and: [
    { property: "公開状態", select: { equals: "公開承認" } },
    { property: "公開先", select: { equals: config.publishTarget } }
  ] };
  assert.deepEqual(calls, [
    ["POST", query, { page_size: 100, filter }],
    ["POST", query, { page_size: 100, filter, start_cursor: "next" }],
    ["PATCH", "https://api.notion.com/v1/pages/ready", { properties: {
      "公開状態": { select: { name: "公開済み" } }, "公開URL": { url: "https://example.org/ready" }
    } }]
  ]);
});
