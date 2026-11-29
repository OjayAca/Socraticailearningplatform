import { describe, expect, it } from "vitest";
import {
  isValidProfilePhotoDataUrl,
  MAX_PROFILE_PHOTO_DATA_URL_LENGTH,
  MAX_RAW_PROFILE_PHOTO_BYTES,
  prepareProfilePhotoDataUrl,
} from "@/lib/media/profile-photo";

describe("profile photo validation and preparation", () => {
  it("accepts bounded raster webp, jpeg, and png base64 data URLs", () => {
    expect(
      isValidProfilePhotoDataUrl(
        "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=",
      ),
    ).toBe(true);
    expect(isValidProfilePhotoDataUrl("data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==")).toBe(true);
    expect(isValidProfilePhotoDataUrl("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==")).toBe(true);
  });

  it("rejects svg, non-image, empty, and oversized data URLs", () => {
    expect(isValidProfilePhotoDataUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBe(false);
    expect(isValidProfilePhotoDataUrl("https://example.com/avatar.png")).toBe(false);
    expect(isValidProfilePhotoDataUrl("")).toBe(false);
    expect(isValidProfilePhotoDataUrl(null)).toBe(false);
    expect(
      isValidProfilePhotoDataUrl(
        `data:image/jpeg;base64,${"A".repeat(MAX_PROFILE_PHOTO_DATA_URL_LENGTH)}`,
      ),
    ).toBe(false);
  });

  it("rejects empty files, unsupported MIME types, and files over 5 MB", async () => {
    const emptyFile = new File([], "empty.png", { type: "image/png" });
    await expect(prepareProfilePhotoDataUrl(emptyFile)).rejects.toThrow(/empty/i);

    const svgFile = new File(["<svg></svg>"], "avatar.svg", { type: "image/svg+xml" });
    await expect(prepareProfilePhotoDataUrl(svgFile)).rejects.toThrow(/unsupported/i);

    const oversizedFile = new File(
      [new Uint8Array(MAX_RAW_PROFILE_PHOTO_BYTES + 1)],
      "huge.jpg",
      { type: "image/jpeg" },
    );
    await expect(prepareProfilePhotoDataUrl(oversizedFile)).rejects.toThrow(/5 MB/i);
  });
});
