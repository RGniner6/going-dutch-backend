import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda'
import serverless from 'serverless-http'

let handler: ReturnType<typeof serverless> | undefined

export async function main(event: APIGatewayProxyEventV2, context: Context) {
  if (!handler) {
    const name = process.env.GEMINI_PARAMETER_NAME
    if (!name) throw new Error('GEMINI_PARAMETER_NAME is required')
    const result = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }))
    if (!result.Parameter?.Value) throw new Error('Gemini API key parameter is empty')
    process.env.GEMINI_API_KEY = result.Parameter.Value
    const { app } = await import('./app')
    handler = serverless(app)
  }
  return handler(event, context)
}
