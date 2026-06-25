#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { Memory, MemoryDatabase } from "./db";

const SERVER_NAME = "memory-mcp";
const SERVER_VERSION = "1.0.0";

function formatMemory(memory: Memory): string {
  const tags = memory.tags ? memory.tags : "(none)";
  return [
    `Key: ${memory.key}`,
    `Value: ${memory.value}`,
    `Tags: ${tags}`,
    `Updated: ${memory.updated_at}`,
  ].join("\n");
}

function formatMemories(memories: Memory[]): string {
  return memories.map(formatMemory).join("\n\n---\n\n");
}

function formatTable(memories: Memory[]): string {
  if (memories.length === 0) {
    return "No memories stored yet.";
  }

  const rows = memories.map((m) => ({
    key: m.key,
    value:
      m.value.length > 60 ? `${m.value.slice(0, 57)}...` : m.value,
    tags: m.tags || "-",
    updated: m.updated_at,
  }));

  const keyWidth = Math.max(3, ...rows.map((r) => r.key.length));
  const valueWidth = Math.max(5, ...rows.map((r) => r.value.length));
  const tagsWidth = Math.max(4, ...rows.map((r) => r.tags.length));
  const updatedWidth = Math.max(7, ...rows.map((r) => r.updated.length));

  const header = [
    "Key".padEnd(keyWidth),
    "Value".padEnd(valueWidth),
    "Tags".padEnd(tagsWidth),
    "Updated".padEnd(updatedWidth),
  ].join(" | ");

  const separator = "-".repeat(header.length);
  const body = rows
    .map((r) =>
      [
        r.key.padEnd(keyWidth),
        r.value.padEnd(valueWidth),
        r.tags.padEnd(tagsWidth),
        r.updated.padEnd(updatedWidth),
      ].join(" | ")
    )
    .join("\n");

  return `${header}\n${separator}\n${body}`;
}

function errorResult(message: string): CallToolResult {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

function textResult(text: string): CallToolResult {
  return {
    content: [{ type: "text", text }],
  };
}

type ToolSchema = Record<string, z.ZodTypeAny>;
type ToolHandler = (args: Record<string, unknown>) => Promise<CallToolResult>;

function registerMemoryTool(
  server: McpServer,
  name: string,
  description: string,
  inputSchema: ToolSchema,
  handler: ToolHandler
): void {
  const register = server.registerTool as (
    toolName: string,
    config: { description: string; inputSchema: ToolSchema },
    cb: ToolHandler
  ) => void;
  register(name, { description, inputSchema }, handler);
}

async function main(): Promise<void> {
  const db = new MemoryDatabase();

  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  registerMemoryTool(
    server,
    "remember",
    "Save a piece of information to memory",
    {
      key: z
        .string()
        .min(1)
        .describe('Short identifier (e.g. "project-stack", "user-preference")'),
      value: z.string().min(1).describe("The information to remember"),
      tags: z
        .string()
        .optional()
        .describe("Comma-separated tags for categorization"),
    },
    async (args) => {
      const key = String(args.key ?? "").trim();
      const value = String(args.value ?? "");
      const tags = args.tags ? String(args.tags).trim() : undefined;
      try {
        db.save(key, value, tags);
        return textResult(
          `Memory saved successfully.\nKey: ${key}\nValue: ${value}${
            tags ? `\nTags: ${tags}` : ""
          }`
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unknown error occurred";
        return errorResult(`Failed to save memory: ${message}`);
      }
    }
  );

  registerMemoryTool(
    server,
    "recall",
    "Search and retrieve memories by keyword",
    {
      query: z
        .string()
        .min(1)
        .describe("Keyword to search in memory keys and values"),
    },
    async (args) => {
      const query = String(args.query ?? "").trim();
      try {
        const memories = db.recall(query);
        if (memories.length === 0) {
          return textResult(`No memories found for: ${query}`);
        }
        return textResult(
          `Found ${memories.length} memor${memories.length === 1 ? "y" : "ies"}:\n\n${formatMemories(memories)}`
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unknown error occurred";
        return errorResult(`Failed to recall memories: ${message}`);
      }
    }
  );

  registerMemoryTool(
    server,
    "forget",
    "Delete a memory by its key",
    {
      key: z.string().min(1).describe("The key of the memory to delete"),
    },
    async (args) => {
      const key = String(args.key ?? "").trim();
      try {
        const deleted = db.forget(key);
        if (deleted) {
          return textResult(`Memory deleted: ${key}`);
        }
        return textResult(`Memory not found: ${key}`);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unknown error occurred";
        return errorResult(`Failed to delete memory: ${message}`);
      }
    }
  );

  registerMemoryTool(
    server,
    "list_memories",
    "List all saved memories",
    {},
    async () => {
      try {
        const memories = db.list();
        const count = memories.length;
        return textResult(
          `${count} memor${count === 1 ? "y" : "ies"} stored:\n\n${formatTable(memories)}`
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unknown error occurred";
        return errorResult(`Failed to list memories: ${message}`);
      }
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);

  process.on("SIGINT", () => {
    db.close();
    process.exit(0);
  });
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Fatal error starting ${SERVER_NAME}: ${message}`);
  process.exit(1);
});
