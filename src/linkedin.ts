import { chromium, Browser, BrowserContext, Page } from "playwright";
import * as path from "path";
import * as os from "os";
import * as fs from "fs";

const AUTH_DIR = path.join(os.homedir(), ".linkedin-mcp");
const AUTH_FILE = path.join(AUTH_DIR, "auth.json");

export class LinkedInBrowser {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  private ensureAuthDir(): void {
    if (!fs.existsSync(AUTH_DIR)) {
      fs.mkdirSync(AUTH_DIR, { recursive: true });
    }
  }

  private hasAuth(): boolean {
    return fs.existsSync(AUTH_FILE);
  }

  async getPage(): Promise<Page> {
    if (this.page && !this.page.isClosed()) {
      return this.page;
    }
    await this.launch();
    return this.page!;
  }

  private async launch(): Promise<void> {
    this.ensureAuthDir();

    if (this.hasAuth()) {
      // Try headless with saved auth
      this.browser = await chromium.launch({ headless: true });
      this.context = await this.browser.newContext({
        storageState: AUTH_FILE,
      });
      this.page = await this.context.newPage();

      // Verify auth is still valid
      await this.page.goto("https://www.linkedin.com/feed/", {
        waitUntil: "domcontentloaded",
      });

      const url = this.page.url();
      if (!url.includes("/login") && !url.includes("/authwall")) {
        return; // Auth is valid
      }

      // Auth expired — close and re-login
      await this.close();
    }

    await this.loginInteractively();
  }

  private async loginInteractively(): Promise<void> {
    console.error(
      "LinkedIn auth required. A browser window will open for you to log in."
    );
    console.error(
      "After logging in and reaching the LinkedIn feed, auth will be saved automatically."
    );

    this.browser = await chromium.launch({ headless: false });
    this.context = await this.browser.newContext();
    this.page = await this.context.newPage();

    await this.page.goto("https://www.linkedin.com/login", {
      waitUntil: "domcontentloaded",
    });

    // Wait for the user to complete login and reach the feed
    await this.page.waitForURL("**/feed/**", { timeout: 120_000 });

    // Save auth state
    await this.context.storageState({ path: AUTH_FILE });
    console.error("Auth saved. Subsequent runs will be headless.");

    // Switch to headless for actual work
    await this.close();
    this.browser = await chromium.launch({ headless: true });
    this.context = await this.browser.newContext({
      storageState: AUTH_FILE,
    });
    this.page = await this.context.newPage();
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
      this.page = null;
    }
  }
}
