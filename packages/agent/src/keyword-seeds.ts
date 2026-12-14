import { z } from "zod/v4";
import { defineIntegration, defineTool } from "./mcp-sdk.ts";

export const keywordSeeds = defineIntegration({
  id: "frontbase.keyword-seeds", title: "Keyword seed preparation", version: "0.1.0",
}, [defineTool({
  name: "prepare_keywords",
  description: "Clean and deduplicate keyword seeds locally. No search volumes or API calls.",
  effect: "read", permission: "keywords.prepare",
  fields: { keywords: z.array(z.string().trim().min(1).max(250)).min(1).max(100) },
  run({ keywords }) {
    const unique = new Map<string, string>();
    for (const phrase of keywords) {
      const label = phrase.normalize("NFC").replace(/\s+/gu, " ");
      const key = label.toLowerCase();
      if (!unique.has(key)) unique.set(key, label);
    }
    return { keywords: [...unique.values()], duplicatesRemoved: keywords.length - unique.size };
  },
})]);
