import sharp from "sharp"
import { processImage } from "../src/middleware/imageUpload"
import type { NextFunction, Request, Response } from "express"

test("rotates phone photos according to their EXIF orientation", async () => {
  const image = await sharp({
    create: { width: 12, height: 20, channels: 3, background: "white" },
  }).jpeg().withMetadata({ orientation: 6 }).toBuffer()
  const file = { buffer: image, mimetype: "image/jpeg" }
  const next = jest.fn()

  await processImage(
    { file } as unknown as Request,
    {} as Response,
    next as NextFunction,
  )

  const metadata = await sharp(file.buffer).metadata()
  expect([metadata.width, metadata.height]).toEqual([20, 12])
  expect(next).toHaveBeenCalledTimes(1)
})
