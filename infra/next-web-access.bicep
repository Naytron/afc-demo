targetScope = 'resourceGroup'

@description('Resolve this from the separately bootstrapped frontend identity before previewing registry access.')
param frontendPrincipalId string
param acrResourceId string
param registryAssignmentName string = guid(acrResourceId, frontendPrincipalId, 'AcrPull')

module pullAccess 'registry-access.bicep' = {
  name: 'next-web-registry-access'
  scope: resourceGroup(split(acrResourceId, '/')[2], split(acrResourceId, '/')[4])
  params: {
    registryName: split(acrResourceId, '/')[8]
    // Reuse the registry-only module; its legacy parameter name does not grant API permissions.
    apiPrincipalId: frontendPrincipalId
    assignmentName: registryAssignmentName
  }
}
