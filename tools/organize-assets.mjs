import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const cacheRoot = path.join(projectRoot, "data", "asset-cache");
const outputRoot = path.join(projectRoot, "data", "theme-assets");

const themeUrls = {
  christmas: "https://www.pixelplush.dev/parachute/christmas.html",
  winter: "https://www.pixelplush.dev/parachute/winter.html",
  autumn: "https://www.pixelplush.dev/parachute/autumn.html",
  halloween: "https://www.pixelplush.dev/parachute/halloween.html",
  default: "https://www.pixelplush.dev/parachute/index.html",
  pool_splash_red: "https://www.pixelplush.dev/parachute/pool_splash_red.html",
};

const sharedCommonAssets = [
  {
    cacheKey: path.join("www.pixelplush.dev", "parachute", "css", "fonts.css"),
    remoteUrl: "https://www.pixelplush.dev/parachute/css/fonts.css",
    target: path.join("common", "fonts", "fonts.css"),
  },
  {
    cacheKey: path.join("www.pixelplush.dev", "assets", "pinkfluffyunicorn.min.js"),
    remoteUrl: "https://www.pixelplush.dev/assets/pinkfluffyunicorn.min.js",
    target: path.join("common", "scripts", "pinkfluffyunicorn.min.js"),
  },
  {
    cacheKey: path.join("www.pixelplush.dev", "parachute", "js", "parachute.min.js"),
    remoteUrl: "https://www.pixelplush.dev/parachute/js/parachute.min.js",
    target: path.join("common", "scripts", "parachute.min.js"),
  },
];

function toFsPath(...segments) {
  return path.join(...segments);
}

function ensureDir(targetPath) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
}

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Icerik alinamadi: ${response.status} ${url}`);
  }

  return response.text();
}

async function fetchBinary(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Asset alinamadi: ${response.status} ${url}`);
  }

  return Buffer.from(await response.arrayBuffer());
}

function parseQuotedString(input, startIndex) {
  const quote = input[startIndex];

  if (quote !== `"` && quote !== `'`) {
    throw new Error("Beklenen metin alani bulunamadi.");
  }

  let index = startIndex + 1;
  let value = "";

  while (index < input.length) {
    const current = input[index];

    if (current === "\\" && index + 1 < input.length) {
      value += current + input[index + 1];
      index += 2;
      continue;
    }

    if (current === quote) {
      return {
        value: JSON.parse(`${quote}${value}${quote}`),
        endIndex: index,
      };
    }

    value += current;
    index += 1;
  }

  throw new Error("Metin alani tamamlanamadi.");
}

function findMatchingBrace(input, startIndex) {
  let depth = 0;
  let index = startIndex;
  let inString = null;

  while (index < input.length) {
    const current = input[index];

    if (inString) {
      if (current === "\\") {
        index += 2;
        continue;
      }

      if (current === inString) {
        inString = null;
      }

      index += 1;
      continue;
    }

    if (current === `"` || current === `'`) {
      inString = current;
      index += 1;
      continue;
    }

    if (current === "{") {
      depth += 1;
    } else if (current === "}") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }

    index += 1;
  }

  throw new Error("Config blogu tamamlanamadi.");
}

function extractSetupGameDefinition(html) {
  const setupIndex = html.indexOf("setupGame(");
  if (setupIndex === -1) {
    throw new Error("setupGame cagrisi bulunamadi.");
  }

  const titleStart = html.indexOf(`"`, setupIndex);
  const titleResult = parseQuotedString(html, titleStart);
  const configStart = html.indexOf("{", titleResult.endIndex);

  if (configStart === -1) {
    throw new Error("Tema config blogu bulunamadi.");
  }

  const configEnd = findMatchingBrace(html, configStart);
  const configLiteral = html.slice(configStart, configEnd + 1);
  const config = Function(`"use strict"; return (${configLiteral});`)();

  return {
    title: titleResult.value,
    config,
  };
}

function looksLikeAssetReference(value) {
  if (typeof value !== "string") {
    return false;
  }

  if (!value || value.startsWith("#") || value.startsWith("http://") || value.startsWith("https://")) {
    return false;
  }

  if (!value.includes("/")) {
    return false;
  }

  return true;
}

function normalizeAssetReference(value) {
  if (!looksLikeAssetReference(value)) {
    return null;
  }

  if (/\.(png|jpg|jpeg|webp|gif|svg|mp3|wav|ogg)$/i.test(value)) {
    return value;
  }

  return `${value}.png`;
}

function collectAssetReferences(input, bucket = new Set()) {
  if (Array.isArray(input)) {
    for (const item of input) {
      collectAssetReferences(item, bucket);
    }
    return bucket;
  }

  if (input && typeof input === "object") {
    for (const [key, value] of Object.entries(input)) {
      if (key === "path") {
        continue;
      }
      collectAssetReferences(value, bucket);
    }
    return bucket;
  }

  if (typeof input === "string") {
    const normalized = normalizeAssetReference(input);
    if (normalized) {
      bucket.add(normalized);
    }
  }

  return bucket;
}

async function ensureCachedFile(cacheKey, remoteUrl) {
  const targetPath = path.join(cacheRoot, cacheKey);
  ensureDir(targetPath);

  if (!fs.existsSync(targetPath)) {
    const buffer = await fetchBinary(remoteUrl);
    fs.writeFileSync(targetPath, buffer);
  }

  return targetPath;
}

function copyIntoTheme(sourcePath, relativeTarget) {
  const destination = path.join(outputRoot, relativeTarget);
  ensureDir(destination);
  fs.copyFileSync(sourcePath, destination);
}

async function buildThemeAssetMap() {
  const byTheme = {};

  for (const [theme, url] of Object.entries(themeUrls)) {
    const html = await fetchText(url);
    const { title, config } = extractSetupGameDefinition(html);
    const assets = Array.from(collectAssetReferences(config)).sort();
    byTheme[theme] = { url, title, assets };
  }

  return byTheme;
}

function buildSharedUsage(themeAssetMap) {
  const usage = new Map();

  for (const [theme, entry] of Object.entries(themeAssetMap)) {
    for (const asset of entry.assets) {
      if (!usage.has(asset)) {
        usage.set(asset, new Set());
      }
      usage.get(asset).add(theme);
    }
  }

  return usage;
}

async function main() {
  fs.mkdirSync(cacheRoot, { recursive: true });

  if (fs.existsSync(outputRoot)) {
    fs.rmSync(outputRoot, { recursive: true, force: true });
  }

  fs.mkdirSync(outputRoot, { recursive: true });

  const themeAssetMap = await buildThemeAssetMap();
  const usageMap = buildSharedUsage(themeAssetMap);
  const manifest = {
    generated_at: new Date().toISOString(),
    source_root: cacheRoot,
    themes: {},
    shared_assets: [],
    missing_assets: [],
  };

  for (const commonAsset of sharedCommonAssets) {
    const cached = await ensureCachedFile(commonAsset.cacheKey, commonAsset.remoteUrl);
    copyIntoTheme(cached, commonAsset.target);
  }

  for (const [theme, entry] of Object.entries(themeAssetMap)) {
    manifest.themes[theme] = {
      title: entry.title,
      url: entry.url,
      assets: [],
    };

    for (const asset of entry.assets) {
      const cacheKey = path.join("cdn.jsdelivr.net", "gh", "pixelplush", "assets", ...asset.split("/"));
      const remoteUrl = `https://cdn.jsdelivr.net/gh/pixelplush/assets/${asset.replace(/\\/g, "/")}`;

      try {
        const cached = await ensureCachedFile(cacheKey, remoteUrl);
        const relativeTarget = path.join(theme, ...asset.split("/"));
        copyIntoTheme(cached, relativeTarget);

        manifest.themes[theme].assets.push({
          asset,
          used_by: Array.from(usageMap.get(asset) ?? []).sort(),
          shared: (usageMap.get(asset)?.size ?? 0) > 1,
        });
      } catch (error) {
        manifest.missing_assets.push({
          theme,
          asset,
          remoteUrl,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  for (const [asset, themes] of usageMap.entries()) {
    if (themes.size > 1) {
      manifest.shared_assets.push({
        asset,
        used_by: Array.from(themes).sort(),
      });
    }
  }

  manifest.shared_assets.sort((a, b) => a.asset.localeCompare(b.asset));
  manifest.missing_assets.sort((a, b) => `${a.theme}:${a.asset}`.localeCompare(`${b.theme}:${b.asset}`));

  fs.writeFileSync(
    path.join(outputRoot, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf8",
  );

  console.log(`Tema asset klasorleri gercek kullanim listesine gore olusturuldu: ${outputRoot}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
