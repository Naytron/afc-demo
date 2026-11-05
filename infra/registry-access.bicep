targetScope = 'resourceGroup'

param registryName string
param apiPrincipalId string
param assignmentName string

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: registryName
}

resource pullAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: assignmentName
  scope: registry
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
    principalId: apiPrincipalId
    principalType: 'ServicePrincipal'
  }
}
