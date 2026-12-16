targetScope = 'resourceGroup'

@allowed(['dev', 'prod'])
param environment string
param location string = 'eastus2'
param owner string
param costCenter string
param acrLoginServer string
@description('Immutable afc-web-next image digest from a verified version-2 release manifest.')
param webImage string
param apiUrl string
param alertActionGroupId string = ''
param manageLegacyAvailability bool = false
@description('Explicit production-only indexing opt-in. Pages with synthetic or missing source metadata still remain noindex.')
param indexingEnabled bool = false

var name = 'afc-web-next-${environment}'
var tags = {
  app: 'afc'
  env: environment
  owner: owner
  costCenter: costCenter
  managedBy: 'bicep'
}

resource containerEnvironment 'Microsoft.App/managedEnvironments@2024-03-01' existing = {
  name: 'afc-cae-${environment}'
}
resource frontendIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: name
}
resource insights 'Microsoft.Insights/components@2020-02-02' existing = {
  name: 'afc-insights-${environment}'
}
var siteOrigin = 'https://${name}.${containerEnvironment.properties.defaultDomain}'

resource web 'Microsoft.App/containerApps@2024-03-01' = {
  name: name
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${frontendIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: containerEnvironment.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        allowInsecure: false
        targetPort: 8080
        transport: 'auto'
      }
      registries: [
        {
          server: acrLoginServer
          identity: frontendIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'web'
          image: webImage
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'API_BASE_URL', value: apiUrl }
            { name: 'SITE_ORIGIN', value: siteOrigin }
            { name: 'APP_ENVIRONMENT', value: environment }
            { name: 'INDEXING_ENABLED', value: string(indexingEnabled && environment == 'prod') }
          ]
          probes: [
            {
              type: 'Startup'
              httpGet: { path: '/health', port: 8080 }
              periodSeconds: 5
              timeoutSeconds: 3
              failureThreshold: 36
            }
            {
              type: 'Readiness'
              httpGet: { path: '/health', port: 8080 }
              periodSeconds: 5
              timeoutSeconds: 3
              failureThreshold: 3
            }
            {
              type: 'Liveness'
              httpGet: { path: '/health', port: 8080 }
              initialDelaySeconds: 10
              periodSeconds: 15
              timeoutSeconds: 3
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: environment == 'prod' ? 1 : 0
        maxReplicas: environment == 'prod' ? 3 : 1
      }
    }
  }
}

resource availability 'Microsoft.Insights/webtests@2022-06-15' = if (environment == 'prod' || manageLegacyAvailability) {
  name: 'afc-next-web-availability-${environment}'
  location: location
  kind: 'standard'
  tags: union(tags, { 'hidden-link:${insights.id}': 'Resource' })
  properties: {
    SyntheticMonitorId: 'afc-next-web-availability-${environment}'
    Name: 'AFC ${environment} server-rendered football'
    Kind: 'standard'
    Enabled: environment == 'prod'
    Frequency: 300
    Timeout: 30
    RetryEnabled: true
    Locations: [
      { Id: 'us-va-ash-azr' }
      { Id: 'us-ca-sjc-azr' }
    ]
    Request: {
      RequestUrl: '${siteOrigin}/'
      HttpVerb: 'GET'
      FollowRedirects: false
      ParseDependentRequests: false
    }
    ValidationRules: {
      ExpectedHttpStatusCode: 200
      SSLCheck: true
      SSLCertRemainingLifetimeCheck: 7
      ContentValidation: {
        ContentMatch: 'The Trophy Cabinet'
        IgnoreCase: false
        PassIfTextFound: true
      }
    }
  }
}

resource availabilityAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (environment == 'prod' || manageLegacyAvailability) {
  name: 'afc-next-web-unavailable-${environment}'
  location: 'global'
  tags: tags
  properties: {
    description: 'Public SSR football content failed in two locations. Check web logs and upstream API health.'
    severity: 2
    enabled: environment == 'prod'
    autoMitigate: true
    scopes: [availability.id, insights.id]
    evaluationFrequency: 'PT1M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.WebtestLocationAvailabilityCriteria'
      webTestId: availability.id
      componentId: insights.id
      failedLocationCount: 2
    }
    actions: environment == 'prod' ? [{ actionGroupId: alertActionGroupId }] : []
  }
}

output webUrl string = 'https://${web.properties.configuration.ingress.fqdn}'
output webName string = web.name
