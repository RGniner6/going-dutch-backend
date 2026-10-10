import { GoogleGenAI, Type } from "@google/genai"
import { classifyAdditionalCosts } from "./additionalCostClassifier"
import {
  ReceiptAnalysisResult,
  ReceiptAnalysisResultSchema,
  ReceiptCostExtractionSchema,
} from "../types/receipt"
import { z } from "zod"

const ReceiptExtractionSchema = ReceiptAnalysisResultSchema.omit({
  additionalCosts: true,
}).extend({
  additionalCosts: z.array(ReceiptCostExtractionSchema).optional(),
})

const receiptResponseSchema = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
          price: { type: Type.NUMBER },
        },
        required: ["name", "quantity", "price"],
      },
    },
    additionalCosts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          amount: { type: Type.NUMBER },
        },
        required: ["name", "amount"],
      },
    },
    totalPrice: { type: Type.NUMBER },
    currency: { type: Type.STRING },
    currencySymbol: { type: Type.STRING },
    errorText: { type: Type.STRING },
  },
  required: ["items", "totalPrice", "currency"],
}

const receiptPrompt = `Read the receipt image and extract each item with its name, quantity, and unit price; the final total; currency code and symbol; and any tax, tip, service charge, or surcharge with its amount. If the image is not a readable receipt, return empty items, totalPrice 0, USD currency, and a brief errorText. Use non-negative numbers and standard three-letter currency codes.`

export class ReceiptProcessor {
  constructor(
    apiKey: string,
    private readonly client: GoogleGenAI = new GoogleGenAI({ apiKey }),
  ) {}

  async processReceiptImage(
    imageBuffer: Buffer,
  ): Promise<ReceiptAnalysisResult> {
    try {
      const response = await this.client.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: [
          {
            role: "user",
            parts: [
              { text: receiptPrompt },
              {
                inlineData: {
                  mimeType: "image/jpeg",
                  data: imageBuffer.toString("base64"),
                },
              },
            ],
          },
        ],
        config: {
          temperature: 0.01,
          responseMimeType: "application/json",
          responseJsonSchema: receiptResponseSchema,
        },
      })

      try {
        if (!response.text) {
          throw new Error("Gemini returned an empty response")
        }

        const extraction = ReceiptExtractionSchema.parse(
          JSON.parse(response.text),
        )
        const extractedCosts = extraction.additionalCosts || []
        const classifications = classifyAdditionalCosts(
          extraction.items,
          extraction.totalPrice,
          extractedCosts,
        )
        const result = ReceiptAnalysisResultSchema.parse({
          ...extraction,
          additionalCosts: extractedCosts.map((cost, index) => ({
            ...cost,
            additionalCost: classifications[index],
          })),
        })
        this.validateBusinessLogic(result)
        return result
      } catch (validationError) {
        console.warn(
          "Failed to parse receipt data, returning safe default:",
          validationError,
        )
        return this.getParsingErrorResult()
      }
    } catch (error) {
      console.error("Error processing receipt:", error)

      throw new Error(
        `Failed to process receipt: ${error instanceof Error ? error.message : "Unknown error"}`,
      )
    }
  }

  private getParsingErrorResult(): ReceiptAnalysisResult {
    return {
      items: [],
      totalPrice: 0,
      currency: "USD",
      currencySymbol: "$",
      additionalCosts: [],
      errorText: "parsing error",
    }
  }

  private validateBusinessLogic(result: ReceiptAnalysisResult): void {
    const costsAreClassified = (result.additionalCosts || []).every(
      (cost) => cost.additionalCost !== null,
    )

    if (!result.errorText && result.items.length > 0 && costsAreClassified) {
      const itemsTotal = result.items.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0,
      )
      const additionalCosts = (result.additionalCosts || [])
        .filter((cost) => cost.additionalCost)
        .reduce((sum, cost) => sum + cost.amount, 0)
      const calculatedTotal = itemsTotal + additionalCosts

      if (Math.abs(calculatedTotal - result.totalPrice) > 0.01) {
        console.warn(
          `Total price mismatch: calculated ${calculatedTotal}, reported ${result.totalPrice}`,
        )
      }
    }

    if (result.currency && result.currency.length !== 3) {
      throw new Error(
        `Invalid currency format: ${result.currency}. Expected 3-letter code (e.g., USD, EUR)`,
      )
    }

    if (result.errorText && result.items.length > 0) {
      throw new Error("Images with errors should have empty items array")
    }

    if (!result.errorText && result.items.length === 0) {
      console.warn("Receipt processed successfully but no items found")
    }

    for (const cost of result.additionalCosts || []) {
      if (cost.amount < 0) {
        throw new Error(`Additional cost amount cannot be negative: ${cost.name}`)
      }
      if (!cost.name || cost.name.trim().length === 0) {
        throw new Error("Additional cost name cannot be empty")
      }
    }
  }
}
