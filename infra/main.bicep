targetScope = 'resourceGroup'

@allowed([
  'dev'
  'prod'
])
param environment string

param location string = 'eastus2'
param owner string
param costCenter string
param acrLoginServer string
param containerImage string
param acrResourceId string
@description('Optional existing Azure Monitor action group for availability notifications. Alerts remain visible in Azure when empty.')
param alertActionGroupId string = ''
@description('Principal ID of the bootstrapped API identity, resolved before the infrastructure preview.')
param apiPrincipalId string = ''
@description('Optional pre-provisioned API identity for first-time deployments.')
param apiIdentityId string = ''
param apiIdentityClientId string = ''
param apiConfigurationAssignmentName string = guid(resourceGroup().id, 'afc-api-${environment}', 'configuration-reader')
param workflowConfigurationAssignmentName string = guid(resourceGroup().id, 'afc-gh-${environment}', 'configuration-owner')
param registryAssignmentName string = guid(acrResourceId, resourceGroup().id, 'afc-api-${environment}', 'AcrPull')

resource workflowIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: 'afc-gh-${environment}'
}

var tags = {
  app: 'afc'
  env: environment
  owner: owner
  costCenter: costCenter
  region: location
  managedBy: 'bicep'
}
resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'afc-logs-${environment}'
  location: location
  tags: tags
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
  }
}

resource applicationInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'afc-insights-${environment}'
  location: location
  kind: 'web'
  tags: tags
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logAnalytics.id
  }
}

resource appConfiguration 'Microsoft.AppConfiguration/configurationStores@2023-03-01' = {
  name: 'afc-appconfig-${environment}'
  location: location
  tags: tags
  sku: {
    name: 'standard'
  }
  properties: {
    disableLocalAuth: true
    publicNetworkAccess: 'Enabled'
  }
}

resource containerEnvironment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: 'afc-cae-${environment}'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalytics.properties.customerId
        sharedKey: logAnalytics.listKeys().primarySharedKey
      }
    }
  }
}

resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'afc-api-${environment}'
  location: location
  tags: tags
  identity: empty(apiIdentityId) ? {
    type: 'SystemAssigned'
  } : {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${apiIdentityId}': {}
    }
  }
  dependsOn: [
    apiConfigurationReader
    registryAccess
  ]
  properties: {
    managedEnvironmentId: containerEnvironment.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 8080
        transport: 'auto'
      }
      registries: [
        {
          server: acrLoginServer
          identity: empty(apiIdentityId) ? 'system' : apiIdentityId
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'api'
          image: containerImage
          env: concat([
            {
              name: 'AppConfiguration__Endpoint'
              value: appConfiguration.properties.endpoint
            }
            {
              name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
              value: applicationInsights.properties.ConnectionString
            }
          ], empty(apiIdentityId) ? [] : [
            {
              name: 'AZURE_CLIENT_ID'
              value: apiIdentityClientId
            }
          ])
          resources: {
            cpu: json(environment == 'prod' ? '0.5' : '0.25')
            memory: environment == 'prod' ? '1Gi' : '0.5Gi'
          }
          // Infrastructure adopts the current image before releasing code, so retain its health route.
          probes: [
            {
              type: 'Startup'
              httpGet: {
                path: '/health'
                port: 8080
              }
              periodSeconds: 5
              timeoutSeconds: 3
              failureThreshold: 36
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/health'
                port: 8080
              }
              periodSeconds: 5
              timeoutSeconds: 3
              failureThreshold: 3
            }
            {
              type: 'Liveness'
              httpGet: {
                path: '/health'
                port: 8080
              }
              initialDelaySeconds: 10
              periodSeconds: 15
              timeoutSeconds: 3
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: environment == 'prod' ? 3 : 1
      }
    }
  }
}

resource web 'Microsoft.Web/staticSites@2023-12-01' = {
  name: 'afc-web-${environment}'
  location: location
  kind: 'app'
  tags: tags
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {
    allowConfigFileUpdates: true
    enterpriseGradeCdnStatus: 'Disabled'
  }
}

module accounts 'accounts.bicep' = {
  name: 'accounts-${environment}'
  params: {
    environment: environment
    location: location
    tags: tags
    apiPrincipalId: apiPrincipalId
  }
}

resource apiConfigurationReader 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: apiConfigurationAssignmentName
  scope: appConfiguration
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '516239f1-63e1-4d78-a4de-a74fb236a071')
    principalId: apiPrincipalId
    principalType: 'ServicePrincipal'
  }
}

resource workflowConfigurationOwner 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: workflowConfigurationAssignmentName
  scope: appConfiguration
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '5ae67dd6-50cb-40e7-96ff-dc2bfa4b606b')
    principalId: workflowIdentity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

module registryAccess 'registry-access.bicep' = {
  name: 'registry-access-${environment}'
  scope: resourceGroup(split(acrResourceId, '/')[2], split(acrResourceId, '/')[4])
  params: {
    registryName: split(acrResourceId, '/')[8]
    apiPrincipalId: apiPrincipalId
    assignmentName: registryAssignmentName
  }
}

output apiUrl string = 'https://${api.properties.configuration.ingress.fqdn}'
output apiPrincipalId string = empty(apiIdentityId) ? api.identity.principalId : apiPrincipalId
output appConfigurationEndpoint string = appConfiguration.properties.endpoint
output appConfigurationId string = appConfiguration.id
output staticWebAppName string = web.name
output staticWebAppDefaultHostname string = web.properties.defaultHostname
output cosmosEndpoint string = accounts.outputs.cosmosEndpoint
output keyVaultUri string = accounts.outputs.keyVaultUri

resource configurationAvailability 'Microsoft.Insights/webtests@2022-06-15' = {
  name: 'afc-configuration-availability-${environment}'
  location: location
  kind: 'standard'
  tags: union(tags, {
    'hidden-link:${applicationInsights.id}': 'Resource'
  })
  properties: {
    SyntheticMonitorId: 'afc-configuration-availability-${environment}'
    Name: 'AFC ${environment} public configuration'
    Kind: 'standard'
    Enabled: true
    Frequency: 300
    Timeout: 30
    RetryEnabled: true
    Locations: [
      { Id: 'us-va-ash-azr' }
      { Id: 'us-ca-sjc-azr' }
      { Id: 'emea-gb-db3-azr' }
    ]
    Request: {
      RequestUrl: 'https://${api.properties.configuration.ingress.fqdn}/api/configuration'
      HttpVerb: 'GET'
      FollowRedirects: false
      ParseDependentRequests: false
    }
    ValidationRules: {
      ExpectedHttpStatusCode: 200
      SSLCheck: true
      SSLCertRemainingLifetimeCheck: 7
      ContentValidation: {
        ContentMatch: '"authentication":'
        IgnoreCase: false
        PassIfTextFound: true
      }
    }
  }
}

resource availabilityAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'afc-configuration-unavailable-${environment}'
  location: 'global'
  tags: tags
  properties: {
    description: 'Public configuration failed from at least two availability-test locations. Check API readiness, startup and configuration dependencies.'
    severity: 2
    enabled: true
    autoMitigate: true
    scopes: [
      configurationAvailability.id
      applicationInsights.id
    ]
    evaluationFrequency: 'PT1M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.WebtestLocationAvailabilityCriteria'
      webTestId: configurationAvailability.id
      componentId: applicationInsights.id
      failedLocationCount: 2
    }
    actions: empty(alertActionGroupId) ? [] : [
      { actionGroupId: alertActionGroupId }
    ]
  }
}
