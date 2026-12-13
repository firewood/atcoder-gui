import type { BrowserContext, Cookie } from "playwright";
import { FileStore } from "./file-store.js";
import { logError } from "./utils.js";

export interface SessionData {
  cookies: Cookie[];
  origins: [];
}

const SESSION_DEFAULTS: SessionData = {
  cookies: [],
  origins: [],
};

export class SessionManager extends FileStore<SessionData> {
  constructor(useUserConfig: boolean = true, cwd?: string) {
    super("session.json", SESSION_DEFAULTS, useUserConfig, cwd);
  }

  /**
   * Get the stored browser state for restoration
   */
  getStorageState(): SessionData | undefined {
    if (!this.hasSession()) {
      return undefined;
    }
    return this.store;
  }

  async saveStorageState(context: BrowserContext): Promise<void> {
    try {
      // storageState() can open temporary pages to read localStorage for previously visited origins.
      this.set("cookies", await context.cookies());
    } catch (error) {
      logError("save browser state", error);
    }
  }

  /**
   * Clear the stored session data
   */
  clearSession(): void {
    this.store = { ...SESSION_DEFAULTS };
    this.flush();
    console.log("Session data cleared");
  }

  /**
   * Check if session data exists
   */
  hasSession(): boolean {
    return this.store.cookies.length > 0;
  }

  /**
   * Get session information
   */
  getSessionInfo(): { hasSession: boolean; cookieCount: number; originCount: number } {
    return {
      hasSession: this.hasSession(),
      cookieCount: this.store.cookies.length || 0,
      originCount: this.store.origins.length || 0,
    };
  }

  /**
   * Get the path to the session file
   */
  getSessionPath(): string {
    return this.path;
  }

  protected deserialize(text: string): Partial<SessionData> {
    // Ignore localStorage saved by older versions.
    const { cookies } = JSON.parse(text) as Partial<SessionData>;
    return { cookies: cookies ?? [] };
  }

  protected persist(): void {
    this.flush();
  }

  private flush(): void {
    this.atomicWrite(JSON.stringify(this.store, null, 2));
  }
}
