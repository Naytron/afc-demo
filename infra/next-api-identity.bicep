targetScope = 'resourceGroup'

@allowed(['prod'])
param environment string
param location string = 'eastus2'
param owner string
param costCenter string

resource apiIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'afc-api-${environment}'
  location: location
  tags: {
    app: 'afc'
    env: environment
    owner: owner
    costCenter: costCenter
    managedBy: 'bicep'
  }
}

output identityResourceId string = apiIdentity.id
output principalId string = apiIdentity.properties.principalId
