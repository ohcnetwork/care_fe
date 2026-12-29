import { writeFile } from "fs/promises";
import path from "path";

import dotenv from "dotenv";

dotenv.config({ path: path.resolve(import.meta.dirname, "..", ".env") });

const headers = process.env.HEADERS;
const header_folder = path.join(import.meta.dirname, "..", "build");

async function writeHeaders() {
  if (!headers) {
    console.warn("HEADERS environment variable is not set.");
    process.exit(0);
  }

  console.log("HEADERS environment variable is set.");
  const headersPath = path.join(header_folder, "_headers");
  console.log(`Writing headers to file at path: ${headersPath}`);

  try {
    const headerEntries = headers.split(" | ");
    let formattedHeaders = "/*\n";

    for (const header of headerEntries) {
      formattedHeaders += `  ${header}\n`;
    }

    await writeFile(headersPath, formattedHeaders, "utf-8");
    console.log("Headers written to file successfully.");
    process.exit(0);
  } catch (error) {
    console.error("Error writing headers to file:", error);
    process.exit(0);
  }
}

writeHeaders();
