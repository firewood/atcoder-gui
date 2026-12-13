import { Browser, chromium, Page, BrowserContext } from "playwright";
import { SessionManager } from "./session.js";
import { AppConfig } from "./config.js";

export class BrowserManager {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private sessionManager: SessionManager;
  private onPageClose: (() => void) | null = null;

  constructor() {
    this.sessionManager = new SessionManager();
  }

  /**
   * Fetch raw HTML content from a URL within the browser context
   */
  async fetchRawHtml(url: string): Promise<string> {
    if (!this.page) {
      throw new Error("Browser not launched. Call launch() first.");
    }

    const html = await this.page.evaluate(async (url) => {
      const response = await fetch(url);
      return await response.text();
    }, url);

    return html;
  }

  /**
   * Set the callback function to be called when the browser page closes
   */
  setOnPageClose(callback: (() => void) | null): void {
    if (this.page) {
      if (this.onPageClose) {
        this.page.off("close", this.onPageClose);
      }
      this.onPageClose = callback;
      if (callback) {
        this.page.on("close", callback);
      }
    }
  }

  /**
   * Launch a new browser instance with UI
   */
  async launch(config: AppConfig): Promise<void> {
    if (this.browser) {
      await this.close();
    }

    const windowSizeOption = config.windowSize
      ? `--window-size=${config.windowSize?.width},${config.windowSize?.height}`
      : "";
    this.browser = await chromium.launch({
      headless: process.env.CI === "true" || process.env.HEADLESS === "true", // UI mode
      args: ["--disable-blink-features=AutomationControlled", windowSizeOption],
    });

    // Create context with existing storage state if available
    const storageState = this.sessionManager.getStorageState();
    this.context = await this.browser.newContext({
      storageState: storageState,
      colorScheme: config.theme,
      viewport: null, // fit to window size
    });

    this.page = await this.context.newPage();

    // Log session restoration status
    const sessionInfo = this.sessionManager.getSessionInfo();
    if (!sessionInfo.hasSession) {
      console.log("Starting with fresh session");
    }
  }

  /**
   * Open a URL in the browser
   */
  async openUrl(url: string): Promise<void> {
    if (!this.page) {
      throw new Error("Browser not launched. Call launch() first.");
    }

    await this.page.goto(url);
  }

  /**
   * Get the current page instance
   */
  getCurrentPage(): Page | null {
    return this.page;
  }

  /**
   * Get the current URL
   */
  getCurrentUrl(): string | undefined {
    return this.page?.url();
  }

  /**
   * Get the current page content
   */
  async getCurrentPageContent(): Promise<string | undefined> {
    return await this.page?.content();
  }

  /**
   * Get the current browser instance
   */
  getBrowser(): Browser | null {
    return this.browser;
  }

  /**
   * Close the browser
   */
  async close(): Promise<void> {
    if (this.page) {
      this.setOnPageClose(null);
      await this.saveSession({ clearOrigins: true });
      await this.page.close();
      this.page = null;
    }

    if (this.context) {
      await this.context.close();
      this.context = null;
    }

    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  /**
   * Check if browser is running
   */
  isRunning(): boolean {
    return this.browser !== null && this.page !== null;
  }

  /**
   * Get session manager for manual session operations
   */
  getSessionManager(): SessionManager {
    return this.sessionManager;
  }

  /**
   * Manually save the current session state
   */
  async saveSession(options: { clearOrigins?: boolean } = {}): Promise<void> {
    if (this.context) {
      await this.sessionManager.saveStorageState(this.context, options);
    } else {
      console.log("No browser context available to save");
    }
  }

  /**
   * Clear the stored session data
   */
  clearSession(): void {
    this.sessionManager.clearSession();
  }

  /**
   * Get session information
   */
  getSessionInfo(): { hasSession: boolean; cookieCount: number; originCount: number } {
    return this.sessionManager.getSessionInfo();
  }
}
