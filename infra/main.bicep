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
@description('Required by protected deployment. Existing enabled Azure Monitor action group for cost alerts.')
param alertActionGroupId string = ''
@description('UTC first of the creation month, preserved by preview discovery on redeploy.')
param budgetStartDate string = utcNow('yyyy-MM-01')
@description('Disable a previously deployed test and alert without creating them on new stacks.')
param manageLegacyAvailability bool = false
@description('Principal ID of the bootstrapped API identity, resolved before the infrastructure preview.')
param apiPrincipalId string = ''
@description('Optional pre-provisioned API identity for first-time deployments.')
param apiIdentityId string = ''
param apiIdentityClientId string = ''
@description('Keep the original endpoint during preparation or an approved rollback.')
param legacyConfigurationEndpoint string = ''
param apiConfigurationAssignmentName string = guid(resourceGroup().id, 'afc-api-${environment}', 'configuration-reader-v2')
param workflowConfigurationAssignmentName string = guid(resourceGroup().id, 'afc-gh-${environment}', 'configuration-owner-v2')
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
    workspaceCapping: {
      dailyQuotaGb: json(environment == 'prod' ? '0.25' : '0.05')
    }
  }
}

var budget = {
  category: 'Cost'
  amount: environment == 'prod' ? 45 : 10
  timeGrain: 'Monthly'
  timePeriod: {
    startDate: '${budgetStartDate}T00:00:00Z'
  }
}
var notification = {
  enabled: true
  operator: 'GreaterThanOrEqualTo'
  contactEmails: []
  contactGroups: [alertActionGroupId]
}

// Keep each budget within the Consumption API's five-notification limit.
resource actualBudget 'Microsoft.Consumption/budgets@2024-08-01' = {
  name: 'afc-actual-${environment}'
  properties: union(budget, {
    notifications: {
      actual50: union(notification, { threshold: 50, thresholdType: 'Actual' })
      actual80: union(notification, { threshold: 80, thresholdType: 'Actual' })
      actual100: union(notification, { threshold: 100, thresholdType: 'Actual' })
    }
  })
}

resource forecastBudget 'Microsoft.Consumption/budgets@2024-08-01' = {
  name: 'afc-forecast-${environment}'
  properties: union(budget, {
    notifications: {
      forecast50: union(notification, { threshold: 50, thresholdType: 'Forecasted' })
      forecast80: union(notification, { threshold: 80, thresholdType: 'Forecasted' })
      forecast100: union(notification, { threshold: 100, thresholdType: 'Forecasted' })
    }
  })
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

// Standard stores cannot be downgraded in place. The original remains available for rollback.
resource appConfiguration 'Microsoft.AppConfiguration/configurationStores@2024-05-01' = {
  name: 'afc-appconfig-${environment}-v2'
  location: location
  tags: tags
  sku: {
    name: 'developer'
  }
  properties: {
    disableLocalAuth: true
    publicNetworkAccess: 'Enabled'
  }
}

var configurationEndpoint = empty(legacyConfigurationEndpoint) ? appConfiguration.properties.endpoint : legacyConfigurationEndpoint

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
              value: configurationEndpoint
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
            cpu: json('0.25')
            memory: '0.5Gi'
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
        minReplicas: environment == 'prod' ? 1 : 0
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
output appConfigurationEndpoint string = configurationEndpoint
output appConfigurationId string = empty(legacyConfigurationEndpoint) ? appConfiguration.id : resourceId('Microsoft.AppConfiguration/configurationStores', 'afc-appconfig-${environment}')
output staticWebAppName string = web.name
output staticWebAppDefaultHostname string = web.properties.defaultHostname
output cosmosEndpoint string = accounts.outputs.cosmosEndpoint
output keyVaultUri string = accounts.outputs.keyVaultUri

resource configurationAvailability 'Microsoft.Insights/webtests@2022-06-15' = if (manageLegacyAvailability) {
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
    Enabled: false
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

resource availabilityAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (manageLegacyAvailability) {
  name: 'afc-configuration-unavailable-${environment}'
  location: 'global'
  tags: tags
  properties: {
    description: 'Public configuration failed from at least two availability-test locations. Check API readiness, startup and configuration dependencies.'
    severity: 2
    enabled: false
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
    actions: []
  }
}
