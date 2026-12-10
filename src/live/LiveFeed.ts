/**
 * What it is: a ring buffer of the last analytics events of one workspace, read by the "Ao vivo" admin screen.
 * Why it exists: the analyst sees each event as it goes through the flow. It is kept in memory only (never on disk
 *   or in logs), and ids only go up, so a reconnecting stream can skip what it already showed.
 * Used by: WorkspaceAnalytics.ts (one feed per workspace), AdminService.ts, adminRoutes.tsx (the stream).
 */

export type LiveDestination = 'amplitude' | 'braze' | 'airbridge' | 'amplitude_ai';
export type LiveMode = 'simulacao' | 'enviado';

/** One line of the live screen. `properties` never carry free text: only ids, amounts, closed lists or field names. */
export interface LiveEntry {
  /** 1, 2, 3... per feed. */
  id: number;
  /** ISO time the entry was recorded. */
  at: string;
  kind: 'event' | 'ai_turn' | 'rejected';
  /** Event name, or the agent name for ai_turn. */
  name: string;
  /** Empty for rejected events. */
  destinations: { name: LiveDestination; mode: LiveMode }[];
  properties: Record<string, string | number | boolean>;
}

/** Keeps the last `capacity` entries of one workspace and tells the open streams about each new one. */
export class LiveFeed {
  private readonly entries: LiveEntry[] = [];
  private readonly listeners = new Set<(entry: LiveEntry) => void>();
  private nextId = 1;

  constructor(
    private readonly capacity = 200,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Adds an entry, drops the oldest when full, and tells every listener. */
  record(entry: Omit<LiveEntry, 'id' | 'at'>): LiveEntry {
    const stored: LiveEntry = { ...entry, id: this.nextId, at: this.now().toISOString() };
    this.nextId += 1;
    this.entries.push(stored);
    if (this.entries.length > this.capacity) this.entries.shift();
    for (const listener of [...this.listeners]) {
      try {
        listener(stored);
      } catch {
        // One broken listener must not stop the others or the tracking that called record().
      }
    }
    return stored;
  }

  /** The newest `limit` entries with an id above `afterId`, oldest first. */
  recent(afterId = 0, limit = 50): LiveEntry[] {
    const newer = this.entries.filter((entry) => entry.id > afterId);
    return newer.slice(Math.max(0, newer.length - limit));
  }

  /** Calls `listener` for each new entry. Returns the function that stops it. */
  subscribe(listener: (entry: LiveEntry) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Empties the buffer. The ids keep increasing, so an open stream never sees an old id again. */
  clear(): void {
    this.entries.length = 0;
  }

  /** How many entries the buffer holds now. */
  size(): number {
    return this.entries.length;
  }
}
