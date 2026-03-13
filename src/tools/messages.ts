import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { LinkedInBrowser } from "../linkedin.js";

export function registerMessageTools(
  server: McpServer,
  browser: LinkedInBrowser
) {
  server.tool(
    "get_conversations",
    "List recent LinkedIn messaging conversations",
    {
      limit: z
        .number()
        .min(1)
        .max(20)
        .default(10)
        .describe("Max conversations to return"),
    },
    async ({ limit }) => {
      const page = await browser.getPage();

      await page.goto("https://www.linkedin.com/messaging/", {
        waitUntil: "domcontentloaded",
      });

      await page
        .waitForSelector(".msg-conversation-listitem", { timeout: 15_000 })
        .catch(() => {});

      // Let conversation list fully render
      await page.waitForTimeout(2000);

      const conversations = await page.evaluate((max: number) => {
        const items = document.querySelectorAll(
          ".msg-conversation-listitem:not(.msg-conversation-card--occluded)"
        );
        const results: Array<{
          index: number;
          name: string;
          lastMessage: string;
          timestamp: string;
        }> = [];

        const seen = new Set<string>();
        let idx = 0;
        for (const item of Array.from(items)) {
          if (idx >= max) break;

          const nameEl = item.querySelector(
            "[class*='participant-names']"
          );
          const lastMsgEl = item.querySelector(
            "[class*='message-snippet']"
          );
          const timeEl = item.querySelector(
            "[class*='time-stamp']"
          );

          const name = nameEl?.textContent?.trim() ?? "Unknown";
          const lastMessage = lastMsgEl?.textContent?.trim() ?? "";
          const timestamp = timeEl?.textContent?.trim() ?? "";

          // Deduplicate by name+snippet+timestamp
          const key = `${name}|${lastMessage}|${timestamp}`;
          if (seen.has(key)) continue;
          seen.add(key);

          results.push({ index: idx, name, lastMessage, timestamp });
          idx++;
        }
        return results;
      }, limit);

      if (conversations.length === 0) {
        return {
          content: [
            { type: "text" as const, text: "No conversations found." },
          ],
        };
      }

      const text = conversations
        .map(
          (c) =>
            `**[${c.index}] ${c.name}** (${c.timestamp})\n   ${c.lastMessage}`
        )
        .join("\n\n");

      return {
        content: [
          {
            type: "text" as const,
            text: `Use the index number with get_messages to read a conversation.\n\n${text}`,
          },
        ],
      };
    }
  );

  server.tool(
    "get_messages",
    "Get messages from a specific LinkedIn conversation",
    {
      conversationIndex: z
        .number()
        .min(0)
        .describe("Index of conversation from get_conversations"),
      limit: z
        .number()
        .min(1)
        .max(50)
        .default(20)
        .describe("Max messages to return"),
    },
    async ({ conversationIndex, limit }) => {
      const page = await browser.getPage();

      // Navigate to messaging if not already there
      if (!page.url().includes("/messaging")) {
        await page.goto("https://www.linkedin.com/messaging/", {
          waitUntil: "domcontentloaded",
        });
        await page
          .waitForSelector(".msg-conversation-listitem", { timeout: 15_000 })
          .catch(() => {});
        await page.waitForTimeout(2000);
      }

      // Click the conversation at the given index
      // Deduplicate the same way as get_conversations to keep indices in sync
      const allItems = await page.$$(
        ".msg-conversation-listitem:not(.msg-conversation-card--occluded)"
      );
      const uniqueItems: typeof allItems = [];
      const seenKeys = new Set<string>();
      for (const item of allItems) {
        const key = await item.evaluate((el) => {
          const name = el.querySelector("[class*='participant-names']")?.textContent?.trim() ?? "";
          const snippet = el.querySelector("[class*='message-snippet']")?.textContent?.trim() ?? "";
          const ts = el.querySelector("[class*='time-stamp']")?.textContent?.trim() ?? "";
          return `${name}|${snippet}|${ts}`;
        });
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          uniqueItems.push(item);
        }
      }

      if (conversationIndex >= uniqueItems.length) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Conversation index ${conversationIndex} out of range. Only ${uniqueItems.length} conversations available.`,
            },
          ],
        };
      }

      await uniqueItems[conversationIndex].click();

      // Wait for message thread to load
      await page
        .waitForSelector(".msg-s-message-list-content", { timeout: 15_000 })
        .catch(() => {});
      await page.waitForTimeout(2000);

      const messages = await page.evaluate((max: number) => {
        const msgEls = document.querySelectorAll(".msg-s-event-listitem");
        const results: Array<{
          sender: string;
          body: string;
          timestamp: string;
        }> = [];

        const seen = new Set<string>();
        // Get the most recent messages (from the end)
        const allMsgs = Array.from(msgEls);
        const slice = allMsgs.slice(-max);

        for (const msg of slice) {
          const senderEl = msg.querySelector(
            "[class*='message-group__name'], [class*='message-group__profile-link']"
          );
          const bodyEl = msg.querySelector(
            "[class*='event-listitem__body'], [class*='event__content']"
          );
          const timeEl = msg.querySelector(
            "[class*='time-heading'], time"
          );

          const sender = senderEl?.textContent?.trim() ?? "Unknown";
          const body = bodyEl?.textContent?.trim() ?? "";
          const timestamp = timeEl?.textContent?.trim() ?? "";

          if (!body) continue;

          // Deduplicate by sender+body+timestamp to avoid dropping messages with
          // the same text (e.g. two "OK" replies). Non-message date-heading elements
          // are already excluded by the `!body` guard above.
          const key = `${sender}|${body}|${timestamp}`;
          if (seen.has(key)) continue;
          seen.add(key);

          results.push({ sender, body, timestamp });
        }
        return results;
      }, limit);

      if (messages.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No messages found in this conversation.",
            },
          ],
        };
      }

      const text = messages
        .map((m) => `**${m.sender}** ${m.timestamp ? `(${m.timestamp})` : ""}\n${m.body}`)
        .join("\n\n---\n\n");

      return {
        content: [{ type: "text" as const, text }],
      };
    }
  );
}
