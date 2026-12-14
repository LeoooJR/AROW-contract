import { buildSnapshot } from "../src/preparation/import/setup.ts";

const [outputDirectory, sourceDirectory] = process.argv.slice(2);
if (outputDirectory === undefined || process.argv.length > 4) {
  console.error("Usage: npm run reference:build -- <new-output-directory> [pinned-source-directory]");
  process.exitCode = 2;
} else {
  try {
    const summary = await buildSnapshot({ outputDirectory, sourceDirectory });
    console.log(JSON.stringify(summary, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
