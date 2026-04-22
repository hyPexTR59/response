import type { V2ThemeCatalogEntry } from "./types.js";

const themeSourceUrls = {
  christmas: "https://www.pixelplush.dev/parachute/christmas.html",
  winter: "https://www.pixelplush.dev/parachute/winter.html",
  autumn: "https://www.pixelplush.dev/parachute/autumn.html",
  halloween: "https://www.pixelplush.dev/parachute/halloween.html",
  default: "https://www.pixelplush.dev/parachute/index.html",
  pool_splash_red: "https://www.pixelplush.dev/parachute/pool_splash_red.html",
} as const;

type ThemeId = keyof typeof themeSourceUrls;

let catalogCache: V2ThemeCatalogEntry[] | null = null;

function parseQuotedString(input: string, startIndex: number) {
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

function findMatchingBrace(input: string, startIndex: number) {
  let depth = 0;
  let index = startIndex;
  let inString: '"' | "'" | null = null;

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

function extractSetupGameDefinition(html: string) {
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
  const config = Function(`"use strict"; return (${configLiteral});`)() as Record<
    string,
    unknown
  >;

  return {
    title: titleResult.value as string,
    config,
  };
}

function normalizeLabel(title: string) {
  return title
    .replace(/^Parachute Drop\s*/i, "")
    .replace(/^\(/, "")
    .replace(/\)$/, "")
    .trim();
}

function toAssetPath(theme: ThemeId, value: string | null | undefined) {
  if (!value) {
    return null;
  }

  if (/\.(png|jpg|jpeg|webp|gif|svg|mp3|wav|ogg)$/i.test(value)) {
    return `/theme-assets/${theme}/${value}`;
  }

  return `/theme-assets/${theme}/${value}.png`;
}

function toVendorAssetPath(value: string) {
  return `/vendor/pixelplush/gh/assets/${value}`;
}

function buildCharacterFrameSet(spritePath: string, facing: "front" | "left" | "right" | "back") {
  return Array.from({ length: 10 }, (_value, index) =>
    toVendorAssetPath(
      `characters/${spritePath}/${spritePath}_${facing}/${spritePath}_${facing}${index + 1}.png`,
    ),
  );
}

function toAssetList(theme: ThemeId, value: unknown): string[] {
  if (!value) {
    return [];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => toAssetList(theme, item));
  }

  if (typeof value === "string") {
    const item = toAssetPath(theme, value);
    return item ? [item] : [];
  }

  return [];
}

function getNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function toCharacterSprites(config: Record<string, unknown>) {
  const charactersValue = config.characters;
  const playableValue = config.playable;

  if (!charactersValue || typeof charactersValue !== "object" || !playableValue || !Array.isArray(playableValue)) {
    return [];
  }

  const characters = charactersValue as Record<string, unknown>;

  return playableValue
    .filter((entry): entry is string => typeof entry === "string")
    .map((characterId) => {
      const pathValue = characters[characterId];
      const spritePath = typeof pathValue === "string" ? pathValue : characterId;
      return {
        id: characterId,
        front: buildCharacterFrameSet(spritePath, "front"),
        left: buildCharacterFrameSet(spritePath, "left"),
        right: buildCharacterFrameSet(spritePath, "right"),
        back: buildCharacterFrameSet(spritePath, "back"),
      };
    });
}

function buildManualTargetFrames(themeId: ThemeId) {
  if (themeId !== "halloween") {
    return null;
  }

  return ["/theme-assets/halloween/game-parachute/cauldron/cauldron.gif"];
}

async function fetchTheme(themeId: ThemeId): Promise<V2ThemeCatalogEntry> {
  const response = await fetch(themeSourceUrls[themeId]);

  if (!response.ok) {
    throw new Error(`Tema alinamadi: ${themeId} (${response.status})`);
  }

  const html = await response.text();
  const { title, config } = extractSetupGameDefinition(html);
  const manualTargetFrames = buildManualTargetFrames(themeId);

  return {
    id: themeId,
    label: normalizeLabel(title),
    sceneWidth: getNumber(config.screenWidth, 1920),
    sceneHeight: getNumber(config.screenHeight, 1080),
    targetWidth: getNumber(config.target_width, 384),
    targetOffset: getNumber(config.target_offset, 0),
    targetYOffset: getNumber(config.target_y_offset, 50),
    targetWalls: getNumber(config.target_walls, 0),
    targetCollideLand: getNumber(config.target_collide_land, 0),
    parachuteOffset: getNumber(config.parachute_offset, 0),
    background: toAssetPath(themeId, typeof config.bg === "string" ? config.bg : null),
    target: manualTargetFrames ?? toAssetList(themeId, config.target),
    targetOverlay: toAssetList(themeId, config.target_overlay),
    targetFront: toAssetList(
      themeId,
      Array.isArray(config.target_front) ? config.target_front : config.target_front,
    ),
    targetFrontlay: toAssetList(themeId, config.target_frontlay),
    targetSplash: toAssetList(themeId, config.target_splash),
    targetSplishsplash: toAssetList(themeId, config.target_splishsplash),
    targetBoosh: toAssetList(themeId, config.target_boosh),
    targetStickies: toAssetList(themeId, config.target_stickies),
    clouds: toAssetList(themeId, config.clouds),
    parachutes: toAssetList(themeId, config.parachutes),
    droplets: toAssetList(themeId, config.droplets),
    characters: toCharacterSprites(config),
    sounds: {
      target: toAssetPath(themeId, typeof config.target_sound === "string" ? config.target_sound : null),
      queue: toAssetPath(themeId, typeof config.queue_sound === "string" ? config.queue_sound : null),
      drop: toAssetPath(themeId, typeof config.drop_sound === "string" ? config.drop_sound : null),
      parachute: toAssetPath(
        themeId,
        typeof config.parachute_sound === "string" ? config.parachute_sound : null,
      ),
    },
  };
}

export async function getV2ThemeCatalog() {
  if (catalogCache) {
    return catalogCache;
  }

  catalogCache = await Promise.all(
    (Object.keys(themeSourceUrls) as ThemeId[]).map((themeId) => fetchTheme(themeId)),
  );

  return catalogCache;
}

export async function getV2ThemeById(themeId: string) {
  const catalog = await getV2ThemeCatalog();
  return (
    catalog.find((theme) => theme.id === themeId) ??
    catalog.find((theme) => theme.id === "christmas") ??
    catalog[0]
  );
}
