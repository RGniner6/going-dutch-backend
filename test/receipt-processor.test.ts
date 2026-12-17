import { GoogleGenAI } from "@google/genai"
import { zodToJsonSchema } from "zod-to-json-schema"
import { ReceiptProcessor } from "../src/services/receiptProcessor"
import { ReceiptExtractionSchema } from "../src/types/receipt"

test("sends receipt images to Gemini and validates its structured response", async () => {
  const receipt = {
    items: [{ name: "Coffee", quantity: 1, price: 4.5 }],
    additionalCosts: [],
    totalPrice: 4.5,
    currency: "AUD",
    currencySymbol: "$",
  }
  const generateContent = jest.fn().mockResolvedValue({
    text: JSON.stringify(receipt),
  })
  const client = {
    models: { generateContent },
  } as unknown as GoogleGenAI
  const processor = new ReceiptProcessor("test-key", client)
  const image = Buffer.from("receipt image")

  await expect(processor.processReceiptImage(image)).resolves.toEqual(receipt)
  expect(generateContent).toHaveBeenCalledWith(
    expect.objectContaining({
      model: "gemini-3.1-flash-lite",
      contents: expect.arrayContaining([
        expect.objectContaining({
          parts: expect.arrayContaining([
            expect.objectContaining({
              inlineData: {
                mimeType: "image/jpeg",
                data: image.toString("base64"),
              },
            }),
          ]),
        }),
      ]),
      config: expect.objectContaining({
        responseMimeType: "application/json",
        responseJsonSchema: expect.any(Object),
      }),
    }),
  )
})

test("classifies fees locally without requesting inclusion judgments from Gemini", async () => {
  const extraction = {
    items: [{ name: "Meal", quantity: 1, price: 10 }],
    additionalCosts: [
      { name: "Tax", amount: 1 },
      { name: "Tip", amount: 2 },
      { name: "Service fee", amount: 4 },
    ],
    totalPrice: 12,
    currency: "AUD",
  }
  const generateContent = jest.fn().mockResolvedValue({
    text: JSON.stringify(extraction),
  })
  const processor = new ReceiptProcessor(
    "test-key",
    { models: { generateContent } } as unknown as GoogleGenAI,
  )

  const result = await processor.processReceiptImage(Buffer.from("receipt"))

  expect(result.additionalCosts).toEqual([
    { name: "Tax", amount: 1, additionalCost: false },
    { name: "Tip", amount: 2, additionalCost: true },
    { name: "Service fee", amount: 4, additionalCost: false },
  ])
  const request = generateContent.mock.calls[0][0]
  expect(request.config.responseJsonSchema).toEqual(
    zodToJsonSchema(ReceiptExtractionSchema as any, { target: "jsonSchema7" }),
  )
  expect(
    request.config.responseJsonSchema.properties.additionalCosts.items.properties,
  ).not.toHaveProperty("additionalCost")
})
