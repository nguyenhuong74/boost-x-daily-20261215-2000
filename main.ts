// Entry checker for the make.fun "boost-x-daily-20261215-2000" bounty.
//
// The scored artefact is POSTS.json: a list of 1-4 X status URLs, all from
// one account. This program validates that list locally (https only, an
// x.com/twitter.com host with no credentials or stray port, a real handle
// and a non-placeholder id), then copies the file byte-for-byte into the
// output directory and reads the copy back to prove the bytes survived the
// trip. Any problem exits non-zero with a message naming the offending
// entry, so a bad list fails loudly here instead of at grading time.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const botDir: string = process.env.MAKEFUN_BOT_DIR ?? ".";
const outputDir: string = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
const sourcePath: string = join(botDir, "POSTS.json");
const targetPath: string = join(outputDir, "POSTS.json");

// Hosts X serves status pages from. Anything else is not a post address.
const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
]);

// /<handle>/status/<id> and nothing after the id.
const STATUS_PATH: RegExp = /^\/([A-Za-z0-9_]{1,15})\/status\/([0-9]+)$/;

function fail(reason: string): never {
  console.error(`error: ${reason}`);
  process.exit(1);
}

interface ParsedPost {
  handle: string;
  id: string;
}

function parsePost(raw: unknown, index: number): ParsedPost {
  const where = `posts[${index}]`;
  if (typeof raw !== "string" || raw.trim() === "") {
    fail(`${where} must be a non-empty string URL`);
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    fail(`${where} is not a parseable URL: ${raw}`);
  }
  if (url.protocol !== "https:") {
    fail(`${where} must use https, got ${url.protocol}// in ${raw}`);
  }
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
    fail(`${where} host ${url.hostname} is not x.com or twitter.com`);
  }
  // A share link never carries credentials or a port; either one means the
  // address was hand-assembled, so refuse it rather than guess.
  if (url.username !== "" || url.password !== "") {
    fail(`${where} must not embed credentials: ${raw}`);
  }
  if (url.port !== "" && url.port !== "443") {
    fail(`${where} must not use non-standard port ${url.port}: ${raw}`);
  }
  const match = STATUS_PATH.exec(url.pathname);
  if (match === null) {
    fail(`${where} path ${url.pathname} is not /<handle>/status/<id>`);
  }
  const handle = match[1].toLowerCase();
  const id = match[2];
  // "i" is X's reserved path prefix (/i/web/status/...), never an account,
  // and this entry must name its posts by the account that made them.
  if (handle === "i") {
    fail(`${where} names no account handle: ${raw}`);
  }
  // The kit's placeholder id starts with 0; a real X status id never does.
  if (id.startsWith("0")) {
    fail(`${where} id ${id} looks like a placeholder, not a real post`);
  }
  return { handle, id };
}

function main(): void {
  let rawBytes: Buffer;
  try {
    rawBytes = readFileSync(sourcePath);
  } catch (err) {
    fail(`cannot read ${sourcePath}: ${(err as Error).message}`);
  }

  let data: unknown;
  try {
    data = JSON.parse(rawBytes.toString("utf8"));
  } catch (err) {
    fail(`${sourcePath} is not valid JSON: ${(err as Error).message}`);
  }

  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    fail(`${sourcePath} must hold a top-level object like {"posts": [...]}`);
  }
  const posts: unknown = (data as Record<string, unknown>).posts;
  if (!Array.isArray(posts)) {
    fail(`${sourcePath} needs a "posts" array`);
  }
  if (posts.length < 1 || posts.length > 4) {
    fail(`posts must list 1 to 4 URLs, found ${posts.length}`);
  }

  const parsed = posts.map((entry, i) => parsePost(entry, i));

  const firstHandle = parsed[0].handle;
  for (const post of parsed) {
    if (post.handle !== firstHandle) {
      fail(
        `all posts must share one handle; saw @${firstHandle} and @${post.handle}`,
      );
    }
  }

  const seenIds = new Set<string>();
  for (const post of parsed) {
    if (seenIds.has(post.id)) {
      fail(`post id ${post.id} is listed more than once`);
    }
    seenIds.add(post.id);
  }

  // Copy the exact source bytes (no re-serialising), then verify.
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(targetPath, rawBytes);
  const copied = readFileSync(targetPath);
  if (!copied.equals(rawBytes)) {
    fail(`copy at ${targetPath} differs from ${sourcePath} byte for byte`);
  }

  console.log(
    `ok: ${parsed.length} post(s) by @${firstHandle} validated; ` +
      `POSTS.json copied byte-identical to ${targetPath}`,
  );
}

main();
