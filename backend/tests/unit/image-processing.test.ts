import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectImageType, processImage } from "../../src/modules/media/image-processing.ts";

describe("görsel işleme", () => {
  it("sihirli baytlardan türü tanır", async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).png().toBuffer();
    expect(detectImageType(png)).toBe("png");
    expect(detectImageType(Buffer.from("<?php echo 1; ?>"))).toBeNull();
  });

  it("EXIF bilgisini siler ve WebP'ye dönüştürür", async () => {
    const jpeg = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: "#123456" } })
      .jpeg()
      .withExif({ IFD0: { Model: "SecretPhone" } })
      .toBuffer();
    expect(jpeg.includes(Buffer.from("SecretPhone"))).toBe(true);
    const out = await processImage({ filename: "a.jpg", buffer: jpeg });
    expect(out.mimeType).toBe("image/webp");
    expect(out.width).toBe(2048);
    expect(out.buffer.includes(Buffer.from("SecretPhone"))).toBe(false);
    expect(out.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("resim kılığındaki metni reddeder", async () => {
    await expect(processImage({ filename: "x.jpg", buffer: Buffer.from("not an image") })).rejects.toMatchObject({
      code: "UNSUPPORTED_MEDIA_TYPE",
    });
  });
});
