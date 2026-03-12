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
        .waitForSelector(
          ".msg-conversations-container__conversations-list, .msg-conversation-listitem",
          { timeout: 15_000 }
        )
        .catch(() => {});

      // Let conversation list fully render
      await page.waitForTimeout(2000);

      const conversations = await page.evaluate((max: number) => {
        const items = document.querySelectorAll(
          ".msg-conversation-listitem, .msg-conversation-card"
        );
        const results: Array<{
          index: number;
          name: string;
          lastMessage: string;
          timestamp: string;
        }> = [];

        for (const [i, item] of Array.from(items).slice(0, max).entries()) {
          const nameEl = item.querySelector(
            ".msg-conversation-listitem__participant-names, .msg-conversation-card__participant-names"
          );
          const lastMsgEl = item.querySelector(
            ".msg-conversation-card__message-snippet, .msg-conversation-listitem__message-snippet"
          );
          const timeEl = item.querySelector(
            ".msg-conversation-listitem__time-stamp, .msg-conversation-card__time-stamp"
          );

          results.push({
            index: i,
            name: nameEl?.textContent?.trim() ?? "Unknown",
            lastMessage: lastMsgEl?.textContent?.trim() ?? "",
            timestamp: timeEl?.textContent?.trim() ?? "",
          });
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
          .waitForSelector(
            ".msg-conversation-listitem, .msg-conversation-card",
            { timeout: 15_000 }
          )
          .catch(() => {});
        await page.waitForTimeout(2000);
      }

      // Click the conversation at the given index
      const items = await page.$$(
        ".msg-conversation-listitem, .msg-conversation-card"
      );

      if (conversationIndex >= items.length) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Conversation index ${conversationIndex} out of range. Only ${items.length} conversations available.`,
            },
          ],
        };
      }

      await items[conversationIndex].click();

      // Wait for message thread to load
      await page
        .waitForSelector(".msg-s-message-list-content, .msg-s-message-list", {
          timeout: 15_000,
        })
        .catch(() => {});
      await page.waitForTimeout(2000);

      const messages = await page.evaluate((max: number) => {
        const msgEls = document.querySelectorAll(
          ".msg-s-message-list__event, .msg-s-event-listitem"
        );
        const results: Array<{
          sender: string;
          body: string;
          timestamp: string;
        }> = [];

        // Get the most recent messages (from the end)
        const allMsgs = Array.from(msgEls);
        const slice = allMsgs.slice(-max);

        for (const msg of slice) {
          const senderEl = msg.querySelector(
            ".msg-s-message-group__name, .msg-s-message-group__profile-link"
          );
          const bodyEl = msg.querySelector(
            ".msg-s-event-listitem__body, .msg-s-event__content"
          );
          const timeEl = msg.querySelector(
            ".msg-s-message-list__time-heading, time"
          );

          results.push({
            sender: senderEl?.textContent?.trim() ?? "Unknown",
            body: bodyEl?.textContent?.trim() ?? "",
            timestamp: timeEl?.textContent?.trim() ?? "",
          });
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
