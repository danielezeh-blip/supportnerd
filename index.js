import express from "express";
import Anthropic from "@anthropic-ai/sdk";
import { Client as NotionClient } from "@notionhq/client";
import { WebClient } from "@slack/web-api";

const app = express();
app.use(express.json());

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const notion = new NotionClient({ auth: process.env.NOTION_API_KEY });
const slack = new WebClient(process.env.SLACK_BOT_TOKEN);

// Track processed events to avoid duplicates
const processedEvents = new Set();

// ─── Slack challenge verification ───────────────────────────────────────────
app.post("/slack/events", async (req, res) => {
  const { type, challenge, event } = req.body;

  // Respond to Slack's URL verification challenge
  if (type === "url_verification") {
    return res.json({ challenge });
  }

  // Acknowledge immediately (Slack requires response within 3s)
  res.sendStatus(200);

  // Only handle app_mention events (when someone @mentions the bot)
  if (!event || event.type !== "app_mention" || event.bot_id) return;

  // Deduplicate events
  if (processedEvents.has(event.client_msg_id)) return;
  processedEvents.add(event.client_msg_id);
  setTimeout(() => processedEvents.delete(event.client_msg_id), 60000);

  const question = event.text.replace(/<@[A-Z0-9]+>/g, "").trim();
  const channelId = event.channel;
  const threadTs = event.thread_ts || event.ts;

  console.log(`📩 Question received: "${question}"`);

  try {
    // Show a typing indicator
    await slack.chat.postMessage({
      channel: channelId,
      thread_ts: threadTs,
      text: "🔍 Searching Slack and Notion...",
    });

    // Search Notion and Slack in parallel
    const [notionContext, slackContext] = await Promise.all([
      searchNotion(question),
      searchSlack(channelId, question),
    ]);

    // Ask Claude to synthesize an answer
    const answer = await askClaude(question, notionContext, slackContext);

    // Post the real answer (delete the typing message first if possible)
    await slack.chat.postMessage({
      channel: channelId,
      thread_ts: threadTs,
      text: answer,
      mrkdwn: true,
    });

    console.log(`✅ Replied to: "${question}"`);
  } catch (err) {
    console.error("❌ Error handling message:", err);
    await slack.chat.postMessage({
      channel: channelId,
      thread_ts: threadTs,
      text: "Sorry, I ran into an error fetching that info. Please try again.",
    });
  }
});

// ─── Search Notion ────────────────────────────────────────────────────────────
async function searchNotion(query) {
  try {
    const results = await notion.search({
      query,
      filter: { property: "object", value: "page" },
      page_size: 5,
    });

    if (!results.results.length) return "No relevant Notion pages found.";

    // Fetch content from top 3 pages
    const pages = await Promise.all(
      results.results.slice(0, 3).map(async (page) => {
        const title =
          page.properties?.title?.title?.[0]?.plain_text ||
          page.properties?.Name?.title?.[0]?.plain_text ||
          "Untitled";

        // Get page blocks (content)
        const blocks = await notion.blocks.children.list({
          block_id: page.id,
          page_size: 20,
        });

        const content = blocks.results
          .map((block) => {
            const text = block[block.type]?.rich_text
              ?.map((t) => t.plain_text)
              .join("");
            return text || "";
          })
          .filter(Boolean)
          .join("\n")
          .slice(0, 1000); // Limit content per page

        return `📄 **${title}**\n${content}\nURL: ${page.url}`;
      })
    );

    return pages.join("\n\n---\n\n");
  } catch (err) {
    console.error("Notion search error:", err.message);
    return "Could not search Notion.";
  }
}

// ─── Search Slack history ─────────────────────────────────────────────────────
async function searchSlack(channelId, query) {
  try {
    // Get recent messages from the channel
    const history = await slack.conversations.history({
      channel: channelId,
      limit: 100,
    });

    if (!history.messages?.length) return "No recent Slack messages found.";

    // Simple keyword filter — find messages relevant to the query
    const keywords = query.toLowerCase().split(" ").filter((w) => w.length > 3);
    const relevant = history.messages
      .filter((m) => {
        if (!m.text || m.subtype) return false;
        const lower = m.text.toLowerCase();
        return keywords.some((kw) => lower.includes(kw));
      })
      .slice(0, 10)
      .map((m) => `• ${m.text}`)
      .join("\n");

    return relevant || "No relevant recent Slack messages found.";
  } catch (err) {
    console.error("Slack search error:", err.message);
    return "Could not search Slack history.";
  }
}

// ─── Ask Claude ───────────────────────────────────────────────────────────────
async function askClaude(question, notionContext, slackContext) {
  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1000,
    system: `You are a helpful internal assistant for Chowdeck's support and product team.
Your job is to answer questions from support agents by searching Slack history and Notion docs.

Rules:
- Be concise and direct — support agents need quick answers
- If the answer is clearly in the context, give it confidently
- If you're not sure, say so and point to the Notion page URL
- Format responses with Slack markdown (*bold*, bullet points)
- Never make up information not in the context`,
    messages: [
      {
        role: "user",
        content: `Question from a support agent: "${question}"

--- NOTION DOCS ---
${notionContext}

--- RECENT SLACK MESSAGES ---
${slackContext}

Please answer the question based on the above context.`,
      },
    ],
  });

  return response.content[0].text;
}

// ─── Health check ─────────────────────────────────────────────────────────────
app.get("/", (req, res) => res.send("Chowdeck Slack Bot is running ✅"));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Bot running on port ${PORT}`));
