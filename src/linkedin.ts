import { chromium, Browser, BrowserContext, Page } from "playwright";
import { spawn, ChildProcess, execSync } from "child_process";
import * as path from "path";
import * as os from "os";
import * as fs from "fs";
import * as net from "net";

const AUTH_DIR = path.join(os.homedir(), ".linkedin-mcp");
const AUTH_FILE = path.join(AUTH_DIR, "auth.json");

export class LinkedInBrowser {
  private browserProcess: ChildProcess | null = null;
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  private ensureAuthDir(): void {
    if (!fs.existsSync(AUTH_DIR)) {
      fs.mkdirSync(AUTH_DIR, { recursive: true });
    }
  }

  hasAuth(): boolean {
    return fs.existsSync(AUTH_FILE);
  }

  get authFile(): string {
    return AUTH_FILE;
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

    if (!this.hasAuth()) {
      throw new Error(
        "LinkedIn auth required. Run `npm run login` in the linkedin-mcp directory first."
      );
    }

    // Use Playwright's bundled Chromium for headless operation — works reliably
    // regardless of the host environment (e.g. Claude Desktop subprocess).
    this.browser = await chromium.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
      ],
    });

    this.context = await this.browser.newContext({
      storageState: AUTH_FILE,
    });
    this.page = await this.context.newPage();

    // Verify auth is still valid
    await this.page.goto("https://www.linkedin.com/feed/", {
      waitUntil: "domcontentloaded",
    });

    const url = this.page.url();
    if (
      url.includes("/login") ||
      url.includes("/authwall") ||
      url.includes("/checkpoint/") ||
      url.includes("/uas/login")
    ) {
      await this.close();
      throw new Error(
        "LinkedIn auth expired. Run `npm run login` in the linkedin-mcp directory to re-authenticate."
      );
    }
  }

  // Used only by the login flow, which needs a headed real browser so the user
  // can interact with LinkedIn's login page.
  async spawnAndConnect(headless: boolean): Promise<Browser> {
    const port = await this.findFreePort();
    const chromePath = this.findChromePath();
    const args = [
      `--remote-debugging-port=${port}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-sync",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-setuid-sandbox",
    ];
    if (headless) {
      args.unshift("--headless=new");
    }

    if (chromePath.type === "flatpak") {
      this.browserProcess = spawn(
        "flatpak",
        ["run", chromePath.id, ...args],
        { stdio: ["ignore", "pipe", "pipe"] }
      );
    } else {
      this.browserProcess = spawn(chromePath.path, args, {
        stdio: ["ignore", "pipe", "pipe"],
      });
    }

    this.browserProcess.on("error", (err) => {
      console.error("Browser process error:", err.message);
    });
    this.browserProcess.stderr?.on("data", (d: Buffer) => {
      const line = d.toString().trim();
      if (line) console.error("[browser]", line);
    });

    await this.waitForCDP(port);
    return await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  }

  private findChromePath(): { type: "flatpak"; id: string } | { type: "direct"; path: string } {
    // Check env var first
    if (process.env.CHROME_PATH) {
      return { type: "direct", path: process.env.CHROME_PATH };
    }

    // Check for flatpak ungoogled-chromium
    try {
      const list = execSync("flatpak list --columns=application", { encoding: "utf-8" });
      if (list.includes("io.github.ungoogled_software.ungoogled_chromium")) {
        return { type: "flatpak", id: "io.github.ungoogled_software.ungoogled_chromium" };
      }
      if (list.includes("org.chromium.Chromium")) {
        return { type: "flatpak", id: "org.chromium.Chromium" };
      }
    } catch {}

    // Check for system-installed browsers
    for (const name of ["chromium", "chromium-browser", "google-chrome"]) {
      try {
        const p = execSync(`which ${name}`, { encoding: "utf-8" }).trim();
        if (p) return { type: "direct", path: p };
      } catch {}
    }

    throw new Error(
      "No Chrome/Chromium browser found. Install ungoogled-chromium via flatpak or set CHROME_PATH."
    );
  }

  private async findFreePort(): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.listen(0, "127.0.0.1", () => {
        const addr = srv.address();
        if (addr && typeof addr !== "string") {
          const port = addr.port;
          srv.close(() => resolve(port));
        } else {
          reject(new Error("Failed to find free port"));
        }
      });
      srv.on("error", reject);
    });
  }

  private async waitForCDP(port: number, timeoutMs = 15_000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (res.ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`Chrome CDP not ready after ${timeoutMs}ms on port ${port}`);
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
      this.context = null;
      this.page = null;
    }
    if (this.browserProcess) {
      this.browserProcess.kill();
      this.browserProcess = null;
    }
  }
}
