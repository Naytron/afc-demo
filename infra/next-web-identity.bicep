targetScope = 'resourceGroup'

@allowed(['dev', 'prod'])
param environment string
param location string = 'eastus2'
param owner string
param costCenter string

resource frontendIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'afc-web-next-${environment}'
  location: location
  tags: {
    app: 'afc'
    env: environment
    owner: owner
    costCenter: costCenter
    managedBy: 'bicep'
  }
}

output identityResourceId string = frontendIdentity.id
output principalId string = frontendIdentity.properties.principalId
