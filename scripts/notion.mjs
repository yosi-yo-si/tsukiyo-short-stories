import { setTimeout as sleep } from "node:timers/promises";

function retryAfterMs(value) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds * 1000;
  return Math.max(0, Date.parse(value) - Date.now()) || 0;
}

export function notionClient({ token, config, request = fetch, wait = sleep }) {
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "Notion-Version": config.notionVersion
  };
  let queue = Promise.resolve();
  let delay = 0;

  async function send(url, init) {
    for (let retry = 0; ; retry++) {
      if (delay) await wait(delay);
      delay = 350;
      const response = await request(url, { ...init, headers: { ...headers, ...init.headers } });
      const body = await response.json().catch(() => ({}));
      if (response.ok) return body;
      const { status } = response;
      if (status === 429 || (status >= 500 && status < 600)) {
        delay = Math.max(1000 * 2 ** retry, retryAfterMs(response.headers.get("Retry-After")));
        if (retry < 5) continue;
      }
      throw new Error(`Notion API ${status}: ${body.message ?? response.statusText}`);
    }
  }

  return function notionRequest(url, init = {}) {
    const result = queue.then(() => send(url, init));
    queue = result.catch(() => {});
    return result;
  };
}

export async function queryApprovedPages(notionRequest, config) {
  const pages = [];
  let startCursor;
  do {
    const body = {
      page_size: 100,
      filter: {
        and: [
          { property: "公開状態", select: { equals: "公開承認" } },
          { property: "公開先", select: { equals: config.publishTarget } }
        ]
      }
    };
    if (startCursor) body.start_cursor = startCursor;
    const result = await notionRequest(`https://api.notion.com/v1/data_sources/${config.notionDataSourceId}/query`, {
      method: "POST",
      body: JSON.stringify(body)
    });
    pages.push(...result.results);
    startCursor = result.has_more ? result.next_cursor : undefined;
  } while (startCursor);
  return pages;
}
