#!/usr/bin/env node

import { writeFile } from "node:fs/promises";
import { v4 as uuidv4 } from "uuid";

const appVersion = uuidv4();

const jsonData = {
  version: appVersion,
  built_at: new Date().toISOString(),
  // Set in GitHub Actions; omitted elsewhere
  commit: process.env.GITHUB_SHA,
  ref: process.env.GITHUB_REF,
};

const jsonContent = JSON.stringify(jsonData);

try {
  await writeFile("./public/build-meta.json", jsonContent, {
    flag: "w+",
    encoding: "utf8",
  });
} catch (error) {
  console.error("Failed to generate build metadata:", error);
  process.exitCode = 1;
}
