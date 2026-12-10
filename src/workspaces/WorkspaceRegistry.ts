/**
 * What it is: keeps one SQLite database per user in a folder, and the connections to them that are open right now.
 * Why it exists: per-user workspaces. A user gets their own data file, and the file is chosen from the email with an HMAC key.
 * Used by: server.ts (builds it when WORKSPACES_DIR is set), dispatcher.ts (routes a request to a workspace), WorkspaceSweeper.ts (cleanup).
 *
 * Rules:
 *   - A file is named <key>.db; the key never contains the email or an "@".
 *   - "Last used" is the file's modification time. Opening a workspace touches it, at most once a minute.
 *   - The first open creates the database, applies the migrations and seeds the demo data (the app's createApp callback does that).
 */
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseConnection } from '../database/connection.ts';
import { openDatabase } from '../database/connection.ts';
import { deleteDatabaseFiles } from '../database/files.ts';
import { isWorkspaceKey, workspaceKeyFor } from './workspaceKey.ts';

/** Anything that answers HTTP requests. Hono's app satisfies this. */
export interface WorkspaceApp {
  fetch(request: Request): Response | Promise<Response>;
}

/** One user's workspace: its key, its open database and the app that serves it. */
export interface Workspace {
  key: string;
  db: DatabaseConnection;
  app: WorkspaceApp;
}

/** A workspace file found on disk. */
export interface WorkspaceInfo {
  key: string;
  /** Milliseconds since epoch of the last use (the file's modification time). */
  lastUsedMs: number;
}

export interface WorkspaceRegistryOptions {
  /** Folder that holds the workspace files. Created if missing. */
  dir: string;
  /** HMAC secret for the keys. Never logged. */
  secret: string;
  /** Builds the app for a freshly opened database (migrates, seeds, wires the routes). Gets the key too. */
  createApp: (db: DatabaseConnection, key: string) => WorkspaceApp;
  /** Called when a workspace is deleted for good (delete, or the idle sweep), not on reset. Used to drop per-user keys. */
  onDelete?: (key: string) => void;
  /** Clock in milliseconds. Tests pass a fake one. */
  now?: () => number;
  /** Most workspace files allowed at once. Opening a NEW one past this throws WorkspaceLimitError. Default: no cap. */
  maxWorkspaces?: number;
}

/** Thrown when a new user's workspace would go past the cap (MAX_WORKSPACES). Carries no email. */
export class WorkspaceLimitError extends Error {
  constructor() {
    super('Workspace limit reached');
    this.name = 'WorkspaceLimitError';
  }
}

/** Writes the last-used time at most once per this many milliseconds per workspace. */
export const TOUCH_INTERVAL_MS = 60_000;
/** Folder permissions: read, write and enter for the owner only. */
const OWNER_ONLY_DIR_MODE = 0o700;
/** Database file permissions: read and write for the owner only. */
const OWNER_ONLY_FILE_MODE = 0o600;

interface OpenEntry {
  db: DatabaseConnection;
  workspace: Workspace;
  lastTouchMs: number;
}

/** Owns the workspace files and keeps the open connections in one place. */
export class WorkspaceRegistry {
  private readonly entries = new Map<string, OpenEntry>();
  private readonly now: () => number;
  private readonly maxWorkspaces: number;

  constructor(private readonly options: WorkspaceRegistryOptions) {
    // Only the owner may enter the folder. `mode` is ignored for a folder that already exists, so chmod too.
    mkdirSync(options.dir, { recursive: true, mode: OWNER_ONLY_DIR_MODE });
    chmodSync(options.dir, OWNER_ONLY_DIR_MODE);
    this.now = options.now ?? (() => Date.now());
    this.maxWorkspaces = options.maxWorkspaces ?? Number.POSITIVE_INFINITY;
  }

  /** The workspace key for an email. */
  keyFor(email: string): string {
    return workspaceKeyFor(email, this.options.secret);
  }

  /** Returns the workspace for an email, opening (and creating) it on first use. */
  open(email: string): Workspace {
    const key = this.keyFor(email);
    const now = this.now();
    const entry = this.entries.get(key) ?? this.attach(key);
    if (now - entry.lastTouchMs >= TOUCH_INTERVAL_MS) {
      const when = new Date(now);
      utimesSync(this.pathFor(key), when, when);
      entry.lastTouchMs = now;
    }
    return entry.workspace;
  }

  /** Deletes the workspace of an email and creates it again, with the demo data. */
  reset(email: string): Workspace {
    const key = this.keyFor(email);
    this.close(key);
    deleteDatabaseFiles(this.pathFor(key));
    return this.open(email);
  }

  /** Deletes the workspace of an email (its database and side files). */
  delete(email: string): void {
    this.deleteByKey(this.keyFor(email));
  }

  /** Deletes a workspace by its key. Throws for a key with the wrong shape, before any path is built. */
  deleteByKey(key: string): void {
    this.close(key);
    this.options.onDelete?.(key);
    deleteDatabaseFiles(this.pathFor(key));
  }

  /** Every workspace file on disk, with its last-used time. Other files in the folder are ignored. */
  list(): WorkspaceInfo[] {
    const infos: WorkspaceInfo[] = [];
    for (const name of readdirSync(this.options.dir)) {
      const match = /^([a-f0-9]{32})\.db$/.exec(name);
      if (!match?.[1]) continue;
      try {
        infos.push({ key: match[1], lastUsedMs: statSync(join(this.options.dir, name)).mtimeMs });
      } catch {
        // The file was deleted between the listing and the check: nothing to report.
      }
    }
    return infos;
  }

  /** Closes every open connection. Called on shutdown. */
  closeAll(): void {
    for (const entry of this.entries.values()) {
      entry.db.close();
    }
    this.entries.clear();
  }

  private attach(key: string): OpenEntry {
    const path = this.pathFor(key);
    // Only a NEW file counts against the cap: an existing user is never refused.
    if (!existsSync(path) && this.list().length >= this.maxWorkspaces) {
      throw new WorkspaceLimitError();
    }
    const db = openDatabase(path);
    chmodSync(path, OWNER_ONLY_FILE_MODE);
    try {
      const app = this.options.createApp(db, key);
      const entry: OpenEntry = { db, workspace: { key, db, app }, lastTouchMs: Number.NEGATIVE_INFINITY };
      this.entries.set(key, entry);
      return entry;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  private close(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.db.close();
    this.entries.delete(key);
  }

  private pathFor(key: string): string {
    if (!isWorkspaceKey(key)) {
      throw new Error('Invalid workspace key');
    }
    return join(this.options.dir, `${key}.db`);
  }
}
