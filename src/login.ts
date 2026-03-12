import { LinkedInBrowser } from "./linkedin.js";

async function login() {
  const lb = new LinkedInBrowser();

  console.log("Launching browser for LinkedIn login...");
  const browser = await lb.spawnAndConnect(false);
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto("https://www.linkedin.com/login", {
    waitUntil: "domcontentloaded",
  });

  console.log("Please log in to LinkedIn in the browser window.");
  console.log("Waiting up to 2 minutes for you to complete login...");

  try {
    await page.waitForURL("**/feed/**", { timeout: 120_000 });
  } catch {
    console.error("Login timed out. Please try again.");
    await browser.close().catch(() => {});
    await lb.close();
    process.exit(1);
  }

  await context.storageState({ path: lb.authFile });
  console.log(`Auth saved to ${lb.authFile}`);
  console.log("You can now use the LinkedIn MCP server.");

  await browser.close().catch(() => {});
  await lb.close();
  process.exit(0);
}

login().catch((err) => {
  console.error("Login failed:", err.message);
  process.exit(1);
});
