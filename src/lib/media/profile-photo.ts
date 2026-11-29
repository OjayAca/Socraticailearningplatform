export const SUPPORTED_PROFILE_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const MAX_RAW_PROFILE_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PROFILE_PHOTO_DATA_URL_LENGTH = 100_000;

type SupportedProfilePhotoMimeType = (typeof SUPPORTED_PROFILE_PHOTO_MIME_TYPES)[number];

const RASTER_DATA_URL_PATTERN = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const TARGET_DIMENSIONS = [256, 192] as const;
const QUALITY_STEPS = [0.82, 0.72, 0.6, 0.45] as const;

function isSupportedProfilePhotoMimeType(
  mimeType: string,
): mimeType is SupportedProfilePhotoMimeType {
  return (SUPPORTED_PROFILE_PHOTO_MIME_TYPES as readonly string[]).includes(mimeType);
}

/**
 * Checks whether a value is a bounded raster base64 data URL safe to store and render as a profile photo.
 *
 * @param value - Candidate photo data URL.
 * @returns True when the string matches a bounded WEBP, JPEG, or PNG base64 data URL.
 */
export function isValidProfilePhotoDataUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_PROFILE_PHOTO_DATA_URL_LENGTH &&
    RASTER_DATA_URL_PATTERN.test(value)
  );
}

interface DecodedImageSource {
  width: number;
  height: number;
  draw: (context: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number) => void;
  cleanup: () => void;
}

async function decodeImageSource(file: File): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (context, sx, sy, sw, sh, dw, dh) => context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh),
      cleanup: () => {
        if (typeof bitmap.close === "function") {
          bitmap.close();
        }
      },
    };
  }

  if (typeof Image === "undefined" || typeof URL.createObjectURL !== "function") {
    throw new Error("Image processing is unavailable in this browser.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("The selected image could not be decoded."));
      img.src = objectUrl;
    });
    return {
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
      draw: (context, sx, sy, sw, sh, dw, dh) => context.drawImage(image, sx, sy, sw, sh, 0, 0, dw, dh),
      cleanup: () => {
        if (typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(objectUrl);
        }
      },
    };
  } catch (error) {
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl);
    }
    throw error;
  }
}

function encodeSquareDataUrl(
  source: DecodedImageSource,
  dimension: number,
  mimeType: "image/webp" | "image/jpeg",
  quality: number,
): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = dimension;
  canvas.height = dimension;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const cropSize = Math.min(source.width, source.height);
  const sx = Math.max(0, Math.floor((source.width - cropSize) / 2));
  const sy = Math.max(0, Math.floor((source.height - cropSize) / 2));

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, dimension, dimension);
  source.draw(context, sx, sy, cropSize, cropSize, dimension, dimension);

  const dataUrl = canvas.toDataURL(mimeType, quality);
  if (mimeType === "image/webp" && !dataUrl.startsWith("data:image/webp;base64,")) {
    return null;
  }
  return dataUrl;
}

/**
 * Validates, center-crops to a square, and compresses an uploaded profile image into a bounded data URL.
 *
 * @param file - User-selected PNG, JPEG, or WebP file.
 * @returns A validated raster base64 data URL under {@link MAX_PROFILE_PHOTO_DATA_URL_LENGTH}.
 */
export async function prepareProfilePhotoDataUrl(file: File): Promise<string> {
  if (!file || file.size <= 0) {
    throw new Error("The selected file is empty. Choose a valid PNG, JPG, or WEBP image.");
  }

  if (!isSupportedProfilePhotoMimeType(file.type)) {
    throw new Error("Unsupported image format. Upload a PNG, JPG, or WEBP image.");
  }

  if (file.size > MAX_RAW_PROFILE_PHOTO_BYTES) {
    throw new Error("Profile images must be 5 MB or smaller before compression.");
  }

  if (typeof document === "undefined") {
    throw new Error("Image processing requires a browser environment.");
  }

  const source = await decodeImageSource(file);
  try {
    if (source.width <= 0 || source.height <= 0) {
      throw new Error("The selected image has invalid dimensions.");
    }

    for (const dimension of TARGET_DIMENSIONS) {
      for (const mimeType of ["image/webp", "image/jpeg"] as const) {
        for (const quality of QUALITY_STEPS) {
          const candidate = encodeSquareDataUrl(source, dimension, mimeType, quality);
          if (isValidProfilePhotoDataUrl(candidate)) {
            return candidate;
          }
        }
      }
    }

    throw new Error("This image could not be compressed small enough. Choose a simpler or smaller photo.");
  } finally {
    source.cleanup();
  }
}
