import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { LinkedInBrowser } from "../linkedin.js";

export function registerJobTools(server: McpServer, browser: LinkedInBrowser) {
  server.tool(
    "search_jobs",
    "Search LinkedIn jobs by keywords and optional location",
    {
      keywords: z.string().describe("Job search keywords"),
      location: z.string().optional().describe("Job location filter"),
      limit: z
        .number()
        .min(1)
        .max(25)
        .default(10)
        .describe("Max results to return"),
    },
    async ({ keywords, location, limit }) => {
      const page = await browser.getPage();

      const params = new URLSearchParams({ keywords });
      if (location) params.set("location", location);

      await page.goto(
        `https://www.linkedin.com/jobs/search/?${params.toString()}`,
        { waitUntil: "domcontentloaded" }
      );

      // Wait for job listings to load
      await page
        .waitForSelector(".jobs-search-results-list", { timeout: 15_000 })
        .catch(() => {}); // May not appear if no results

      const jobs = await page.evaluate((max: number) => {
        const cards = document.querySelectorAll(
          ".job-card-container, .jobs-search-results__list-item"
        );
        const results: Array<{
          title: string;
          company: string;
          location: string;
          url: string;
          jobId: string;
        }> = [];

        for (const card of Array.from(cards).slice(0, max)) {
          const titleEl = card.querySelector(
            ".job-card-list__title, .job-card-container__link"
          );
          const companyEl = card.querySelector(
            ".job-card-container__primary-description, .artdeco-entity-lockup__subtitle"
          );
          const locationEl = card.querySelector(
            ".job-card-container__metadata-wrapper li, .artdeco-entity-lockup__caption"
          );

          const href = titleEl?.getAttribute("href") ?? "";
          const jobIdMatch = href.match(/\/jobs\/view\/(\d+)/);

          results.push({
            title: titleEl?.textContent?.trim() ?? "Unknown",
            company: companyEl?.textContent?.trim() ?? "Unknown",
            location: locationEl?.textContent?.trim() ?? "Unknown",
            url: href
              ? `https://www.linkedin.com${href.split("?")[0]}`
              : "Unknown",
            jobId: jobIdMatch?.[1] ?? "",
          });
        }
        return results;
      }, limit);

      if (jobs.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No jobs found for "${keywords}"${location ? ` in ${location}` : ""}.`,
            },
          ],
        };
      }

      const text = jobs
        .map(
          (j, i) =>
            `${i + 1}. **${j.title}**\n   ${j.company} — ${j.location}\n   ID: ${j.jobId}\n   ${j.url}`
        )
        .join("\n\n");

      return {
        content: [{ type: "text" as const, text }],
      };
    }
  );

  server.tool(
    "get_recommended_jobs",
    "Get LinkedIn recommended jobs from the jobs collections page",
    {
      limit: z
        .number()
        .min(1)
        .max(25)
        .default(10)
        .describe("Max results to return"),
    },
    async ({ limit }) => {
      const page = await browser.getPage();

      await page.goto(
        "https://www.linkedin.com/jobs/collections/recommended/",
        { waitUntil: "domcontentloaded" }
      );

      await page
        .waitForSelector(".jobs-job-board-list, .scaffold-layout__list", { timeout: 15_000 })
        .catch(() => {});

      const jobs = await page.evaluate((max: number) => {
        const cards = document.querySelectorAll(
          ".job-card-container, .jobs-search-results__list-item, .job-card-list"
        );
        const results: Array<{
          title: string;
          company: string;
          location: string;
          url: string;
          jobId: string;
        }> = [];

        for (const card of Array.from(cards).slice(0, max)) {
          const titleEl = card.querySelector(
            ".job-card-list__title, .job-card-container__link"
          );
          const companyEl = card.querySelector(
            ".job-card-container__primary-description, .artdeco-entity-lockup__subtitle"
          );
          const locationEl = card.querySelector(
            ".job-card-container__metadata-wrapper li, .artdeco-entity-lockup__caption"
          );

          const href = titleEl?.getAttribute("href") ?? "";
          const jobIdMatch = href.match(/\/jobs\/view\/(\d+)/);

          results.push({
            title: titleEl?.textContent?.trim() ?? "Unknown",
            company: companyEl?.textContent?.trim() ?? "Unknown",
            location: locationEl?.textContent?.trim() ?? "Unknown",
            url: href
              ? `https://www.linkedin.com${href.split("?")[0]}`
              : "Unknown",
            jobId: jobIdMatch?.[1] ?? "",
          });
        }
        return results;
      }, limit);

      if (jobs.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No recommended jobs found. Make sure you are logged in and LinkedIn has recommendations for your profile.",
            },
          ],
        };
      }

      const text = jobs
        .map(
          (j, i) =>
            `${i + 1}. **${j.title}**\n   ${j.company} — ${j.location}\n   ID: ${j.jobId}\n   ${j.url}`
        )
        .join("\n\n");

      return {
        content: [{ type: "text" as const, text }],
      };
    }
  );

  server.tool(
    "get_job",
    "Get full details for a specific LinkedIn job posting",
    {
      jobId: z.string().describe("LinkedIn job ID"),
    },
    async ({ jobId }) => {
      const page = await browser.getPage();

      await page.goto(
        `https://www.linkedin.com/jobs/view/${jobId}/`,
        { waitUntil: "domcontentloaded" }
      );

      await page
        .waitForSelector(".jobs-unified-top-card, .job-details-jobs-unified-top-card__job-title", {
          timeout: 15_000,
        })
        .catch(() => {});

      const job = await page.evaluate(() => {
        const title =
          document.querySelector(
            ".job-details-jobs-unified-top-card__job-title, .jobs-unified-top-card__job-title"
          )?.textContent?.trim() ?? "Unknown";

        const company =
          document.querySelector(
            ".job-details-jobs-unified-top-card__company-name, .jobs-unified-top-card__company-name"
          )?.textContent?.trim() ?? "Unknown";

        const location =
          document.querySelector(
            ".job-details-jobs-unified-top-card__bullet, .jobs-unified-top-card__bullet"
          )?.textContent?.trim() ?? "Unknown";

        const description =
          document.querySelector(
            ".jobs-description__content, .jobs-box__html-content"
          )?.textContent?.trim() ?? "No description available";

        return { title, company, location, description };
      });

      const text = [
        `# ${job.title}`,
        `**Company:** ${job.company}`,
        `**Location:** ${job.location}`,
        `**URL:** https://www.linkedin.com/jobs/view/${jobId}/`,
        "",
        "## Description",
        job.description,
      ].join("\n");

      return {
        content: [{ type: "text" as const, text }],
      };
    }
  );
}
