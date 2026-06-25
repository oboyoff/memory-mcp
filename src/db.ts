import Database from "better-sqlite3";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export interface Memory {
  id: number;
  key: string;
  value: string;
  tags: string;
  created_at: string;
  updated_at: string;
}

const DB_DIR = path.join(os.homedir(), ".memory-mcp");
const DB_PATH = path.join(DB_DIR, "memories.db");

export class MemoryDatabase {
  private db: Database.Database;

  constructor(dbPath: string = DB_PATH) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        tags TEXT DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_key ON memories(key);
    `);
  }

  save(key: string, value: string, tags?: string): void {
    const tagValue = tags ?? "";
    const existing = this.db
      .prepare("SELECT id FROM memories WHERE key = ?")
      .get(key) as { id: number } | undefined;

    if (existing) {
      this.db
        .prepare(
          `UPDATE memories
           SET value = ?, tags = ?, updated_at = CURRENT_TIMESTAMP
           WHERE key = ?`
        )
        .run(value, tagValue, key);
    } else {
      this.db
        .prepare("INSERT INTO memories (key, value, tags) VALUES (?, ?, ?)")
        .run(key, value, tagValue);
    }
  }

  recall(query: string): Memory[] {
    const pattern = `%${query}%`;
    return this.db
      .prepare(
        `SELECT id, key, value, tags, created_at, updated_at
         FROM memories
         WHERE key LIKE ? OR value LIKE ?
         ORDER BY updated_at DESC`
      )
      .all(pattern, pattern) as Memory[];
  }

  forget(key: string): boolean {
    const result = this.db
      .prepare("DELETE FROM memories WHERE key = ?")
      .run(key);
    return result.changes > 0;
  }

  list(): Memory[] {
    return this.db
      .prepare(
        `SELECT id, key, value, tags, created_at, updated_at
         FROM memories
         ORDER BY updated_at DESC`
      )
      .all() as Memory[];
  }

  close(): void {
    this.db.close();
  }
}
