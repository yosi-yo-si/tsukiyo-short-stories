import { loadJson } from "./site-lib.mjs";
import { notionClient, queryApprovedPages } from "./notion.mjs";

export async function markPublished(notionRequest, config, stories) {
  const byId = new Map(stories.filter(story => story.notionPageId)
    .map(story => [story.notionPageId, story]));
  const pages = await queryApprovedPages(notionRequest, config);
  for (const page of pages) {
    const story = byId.get(page.id);
    if (!story) continue;
    const expectedUrl = `${config.publicBaseUrl}/${story.path}`;
    // 公開版より後にNotionが編集されている（保留中の更新など）なら、公開済みにしない。
    // 承認のまま残し、次の同期で改めて検証する。
    if (story.notionLastEditedTime
      && Date.parse(page.last_edited_time) > Date.parse(story.notionLastEditedTime)) {
      console.log(`未反映の変更があるため公開済みにしません: ${story.title}`);
      continue;
    }
    await notionRequest(`https://api.notion.com/v1/pages/${story.notionPageId}`, {
      method: "PATCH",
      body: JSON.stringify({
        properties: {
          "公開状態": { select: { name: "公開済み" } },
          "公開URL": { url: expectedUrl }
        }
      })
    });
    console.log(`Notionを公開済みに更新: ${story.title}`);
  }
}

if (process.argv[1]?.endsWith("/mark-published.mjs")) {
  const token = process.env.NOTION_TOKEN;
  if (!token) throw new Error("NOTION_TOKEN が設定されていません。");
  const config = await loadJson("automation.config.json");
  await markPublished(notionClient({ token, config }), config, await loadJson("content/stories.json"));
}
