import * as cdk from 'aws-cdk-lib'
import * as acm from 'aws-cdk-lib/aws-certificatemanager'
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2'
import * as integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs'
import * as route53 from 'aws-cdk-lib/aws-route53'
import * as targets from 'aws-cdk-lib/aws-route53-targets'
import * as iam from 'aws-cdk-lib/aws-iam'
import { Construct } from 'constructs'
import * as path from 'path'

export class GoingDutchStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props)
    const zoneId = this.node.tryGetContext('hostedZoneId')
    if (!zoneId) throw new Error('Set hostedZoneId to the delegated apps.rahulg.dev zone ID')
    const zone = route53.HostedZone.fromHostedZoneAttributes(this, 'Zone', {
      hostedZoneId: zoneId, zoneName: 'apps.rahulg.dev',
    })
    const parameterName = '/going-dutch/GEMINI_API_KEY'
    const fn = new nodejs.NodejsFunction(this, 'ApiFunction', {
      entry: path.join(__dirname, '../src/lambda.ts'), handler: 'main',
      runtime: lambda.Runtime.NODEJS_22_X, memorySize: 1024,
      timeout: cdk.Duration.seconds(29),
      reservedConcurrentExecutions: 1,
      environment: { NODE_ENV: 'production', GEMINI_PARAMETER_NAME: parameterName, MAX_FILE_SIZE: '4194304', CORS_ORIGINS: 'https://going-dutch.apps.rahulg.dev' },
      bundling: { nodeModules: ['sharp'], forceDockerBundling: true },
    })
    fn.addToRolePolicy(new iam.PolicyStatement({ actions: ['ssm:GetParameter'], resources: [this.formatArn({ service: 'ssm', resource: 'parameter', resourceName: parameterName.slice(1) })] }))
    const name = 'api.going-dutch.apps.rahulg.dev'
    const certificate = new acm.Certificate(this, 'ApiCertificate', { domainName: name, validation: acm.CertificateValidation.fromDns(zone) })
    const domain = new apigwv2.DomainName(this, 'ApiDomain', { domainName: name, certificate })
    const api = new apigwv2.HttpApi(this, 'Api', { defaultIntegration: new integrations.HttpLambdaIntegration('LambdaIntegration', fn), defaultDomainMapping: { domainName: domain } })
    // A shared, best-effort throttle for this API, not a monthly quota.
    const stage = api.defaultStage?.node.defaultChild as apigwv2.CfnStage
    stage.defaultRouteSettings = { throttlingBurstLimit: 2, throttlingRateLimit: 0.1 }
    new route53.ARecord(this, 'ApiAlias', { zone, recordName: 'api.going-dutch', target: route53.RecordTarget.fromAlias(new targets.ApiGatewayv2DomainProperties(domain.regionalDomainName, domain.regionalHostedZoneId)) })
    new cdk.CfnOutput(this, 'ApiUrl', { value: `https://${name}` })
    new cdk.CfnOutput(this, 'DefaultApiUrl', { value: api.apiEndpoint })
  }
}
