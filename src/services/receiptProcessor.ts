import { GoogleGenAI } from "@google/genai"
import { classifyAdditionalCosts } from "./additionalCostClassifier"
import {
  ReceiptAnalysisResult,
  ReceiptAnalysisResultSchema,
  ReceiptExtractionSchema,
} from "../types/receipt"
import { zodToJsonSchema } from "zod-to-json-schema"
import { ZodSchema } from "zod/v3"

const receiptResponseSchema = zodToJsonSchema(
  ReceiptExtractionSchema as unknown as ZodSchema<unknown>,
  { target: "jsonSchema7" },
)

const receiptPrompt = `Read the receipt carefully, following the printed rows from top to bottom.
Extract every charged item, including separately priced upgrades or modifiers. Match each price to its own row; do not merge neighbouring rows or invent missing items. For each item return its printed quantity and unit price. If a row shows a quantity and a line total rather than a unit price, divide the line total by the quantity.
Extract the final total as printed, and extract separately listed tax, tip, service charge, or surcharge as additional costs. Do not include the subtotal, final total, payment details, or explanatory text as items. Do not change printed prices or the printed total to make the arithmetic fit.
Use the receipt's currency code and symbol; use non-negative numbers and a three-letter currency code. If the image is not a readable receipt, return empty items, totalPrice 0, USD currency, and a brief errorText.`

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
