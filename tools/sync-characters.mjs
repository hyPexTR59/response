import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const cacheRoot = path.join(
  projectRoot,
  "data",
  "asset-cache",
  "cdn.jsdelivr.net",
  "gh",
  "pixelplush",
  "assets",
);
const manifestPath = path.join(projectRoot, "data", "character-library.json");
const githubTreeUrl =
  "https://api.github.com/repos/pixelplush/assets/git/trees/master?recursive=1";

function ensureDir(targetPath) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Codex",
      Accept: "application/vnd.github+json",
    },
  });

  if (!response.ok) {
    throw new Error(`Istek basarisiz: ${response.status} ${url}`);
  }

  return response.json();
}

async function fetchBinary(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Codex",
    },
  });

  if (!response.ok) {
    throw new Error(`Dosya alinamadi: ${response.status} ${url}`);
  }

  return Buffer.from(await response.arrayBuffer());
}

async function downloadWithLimit(entries, limit, worker) {
  const queue = [...entries];
  const active = new Set();

  while (queue.length > 0 || active.size > 0) {
    while (queue.length > 0 && active.size < limit) {
      const entry = queue.shift();
      const task = (async () => {
        try {
          await worker(entry);
        } finally {
          active.delete(task);
        }
      })();
      active.add(task);
    }

    if (active.size > 0) {
      await Promise.race(active);
    }
  }
}

function buildManifest(fileEntries) {
  const byCharacter = new Map();

  for (const entry of fileEntries) {
    const [, characterName, ...rest] = entry.path.split("/");
    if (!characterName) {
      continue;
    }

    if (!byCharacter.has(characterName)) {
      byCharacter.set(characterName, {
        id: characterName,
        files: [],
      });
    }

    byCharacter.get(characterName).files.push(rest.join("/"));
  }

  const characters = [...byCharacter.values()]
    .map((entry) => ({
      id: entry.id,
      fileCount: entry.files.length,
      files: entry.files.sort(),
    }))
    .sort((left, right) => left.id.localeCompare(right.id));

  return {
    syncedAt: new Date().toISOString(),
    characterCount: characters.length,
    fileCount: fileEntries.length,
    characters,
  };
}

async function main() {
  console.log("[sync-characters] GitHub tree okunuyor...");
  const tree = await fetchJson(githubTreeUrl);
  const files = (tree.tree ?? []).filter(
    (entry) =>
      entry.type === "blob" &&
      typeof entry.path === "string" &&
      entry.path.startsWith("characters/"),
  );

  console.log(`[sync-characters] ${files.length} karakter dosyasi bulundu.`);

  let downloaded = 0;
  let skipped = 0;

  await downloadWithLimit(files, 8, async (entry) => {
    const localPath = path.join(cacheRoot, entry.path);

    if (fs.existsSync(localPath)) {
      skipped += 1;
      return;
    }

    const rawUrl = `https://raw.githubusercontent.com/pixelplush/assets/master/${entry.path}`;
    const buffer = await fetchBinary(rawUrl);
    ensureDir(localPath);
    fs.writeFileSync(localPath, buffer);
    downloaded += 1;

    if (downloaded % 50 === 0) {
      console.log(`[sync-characters] indirilen: ${downloaded}`);
    }
  });

  const manifest = buildManifest(files);
  ensureDir(manifestPath);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

  console.log(`[sync-characters] tamamlandi. Yeni indirilen: ${downloaded}, zaten olan: ${skipped}`);
  console.log(`[sync-characters] karakter: ${manifest.characterCount}, dosya: ${manifest.fileCount}`);
  console.log(`[sync-characters] manifest: ${manifestPath}`);
}

main().catch((error) => {
  console.error("[sync-characters] hata:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
