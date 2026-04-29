type Rgb = {
  r: number;
  g: number;
  b: number;
};

type Hsl = {
  h: number;
  s: number;
  l: number;
};

const DEFAULT_PALETTE = [
  "#ffd76a",
  "#fff2bb",
  "#f8a9bf",
  "#b8e2c8",
  "#9fd7ff",
  "#d8b8ff",
  "#ffbd8a",
  "#f3e2a7",
];

export async function extractPaletteFromImage(
  imageUrl: string,
  colorCount: number,
): Promise<string[]> {
  const image = await loadImage(imageUrl);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) {
    return expandPalette(DEFAULT_PALETTE, colorCount);
  }

  const size = 96;
  const scale = Math.min(size / image.width, size / image.height, 1);
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const buckets = new Map<string, { rgb: Rgb; count: number; score: number }>();

  for (let index = 0; index < imageData.data.length; index += 4) {
    const alpha = imageData.data[index + 3];

    if (alpha < 180) {
      continue;
    }

    const rgb = {
      r: imageData.data[index],
      g: imageData.data[index + 1],
      b: imageData.data[index + 2],
    };
    const hsl = rgbToHsl(rgb);

    if (hsl.l < 0.18 || hsl.l > 0.95 || hsl.s < 0.08) {
      continue;
    }

    const bucket = {
      r: Math.round(rgb.r / 24) * 24,
      g: Math.round(rgb.g / 24) * 24,
      b: Math.round(rgb.b / 24) * 24,
    };
    const key = `${bucket.r}-${bucket.g}-${bucket.b}`;
    const existing = buckets.get(key);
    const score = 1 + hsl.s * 2 + Math.abs(0.68 - hsl.l);

    if (existing) {
      existing.count += 1;
      existing.score += score;
    } else {
      buckets.set(key, { rgb: bucket, count: 1, score });
    }
  }

  const colors = [...buckets.values()]
    .sort((left, right) => right.count * right.score - left.count * left.score)
    .map(({ rgb }) => toPastelHex(rgb))
    .filter(uniqueColor);

  return expandPalette(colors.length > 0 ? colors : DEFAULT_PALETTE, colorCount);
}

export function expandPalette(seedColors: string[], colorCount: number): string[] {
  const palette = seedColors.length > 0 ? seedColors : DEFAULT_PALETTE;

  return Array.from({ length: colorCount }, (_, index) => {
    const source = palette[index % palette.length];
    const hsl = rgbToHsl(hexToRgb(source));
    const spin = Math.floor(index / palette.length) * 18;

    return hslToHex({
      h: (hsl.h + spin) % 360,
      s: clamp(hsl.s * 0.85 + 0.18, 0.35, 0.78),
      l: clamp(hsl.l * 0.65 + 0.28, 0.68, 0.88),
    });
  });
}

export function getDefaultPalette(colorCount: number): string[] {
  return expandPalette(DEFAULT_PALETTE, colorCount);
}

export function remixPalette(seedColors: string[], colorCount: number): string[] {
  const expanded = expandPalette(seedColors, colorCount);
  const hueShift = randomBetween(-38, 38);
  const saturationShift = randomBetween(-0.08, 0.14);
  const lightnessShift = randomBetween(-0.05, 0.05);
  const remixed = expanded.map((color, index) => {
    const hsl = rgbToHsl(hexToRgb(color));
    const wave = Math.sin(index * 1.7 + hueShift) * 9;

    return hslToHex({
      h: (hsl.h + hueShift + wave + 360) % 360,
      s: clamp(hsl.s + saturationShift, 0.34, 0.82),
      l: clamp(hsl.l + lightnessShift, 0.66, 0.9),
    });
  });

  return shuffle(remixed);
}

function loadImage(imageUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("背景图读取失败"));
    image.src = imageUrl;
  });
}

function toPastelHex(rgb: Rgb): string {
  const hsl = rgbToHsl(rgb);

  return hslToHex({
    h: hsl.h,
    s: clamp(hsl.s * 0.75 + 0.22, 0.32, 0.76),
    l: clamp(hsl.l * 0.55 + 0.35, 0.68, 0.9),
  });
}

function uniqueColor(color: string, index: number, colors: string[]): boolean {
  return colors.indexOf(color) === index;
}

function hexToRgb(hex: string): Rgb {
  const normalized = hex.replace("#", "");
  const value = Number.parseInt(normalized, 16);

  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255,
  };
}

function hslToHex(hsl: Hsl): string {
  const rgb = hslToRgb(hsl);

  return `#${[rgb.r, rgb.g, rgb.b]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l: lightness };
  }

  const delta = max - min;
  const saturation =
    lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue = 0;

  if (max === red) {
    hue = (green - blue) / delta + (green < blue ? 6 : 0);
  } else if (max === green) {
    hue = (blue - red) / delta + 2;
  } else {
    hue = (red - green) / delta + 4;
  }

  return { h: hue * 60, s: saturation, l: lightness };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const hue = h / 60;
  const second = chroma * (1 - Math.abs((hue % 2) - 1));
  const match = l - chroma / 2;
  let red = 0;
  let green = 0;
  let blue = 0;

  if (hue >= 0 && hue < 1) {
    red = chroma;
    green = second;
  } else if (hue >= 1 && hue < 2) {
    red = second;
    green = chroma;
  } else if (hue >= 2 && hue < 3) {
    green = chroma;
    blue = second;
  } else if (hue >= 3 && hue < 4) {
    green = second;
    blue = chroma;
  } else if (hue >= 4 && hue < 5) {
    red = second;
    blue = chroma;
  } else {
    red = chroma;
    blue = second;
  }

  return {
    r: Math.round((red + match) * 255),
    g: Math.round((green + match) * 255),
    b: Math.round((blue + match) * 255),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function shuffle(colors: string[]): string[] {
  const shuffled = [...colors];

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const target = Math.floor(Math.random() * (index + 1));
    const current = shuffled[index];

    shuffled[index] = shuffled[target];
    shuffled[target] = current;
  }

  return shuffled;
}
