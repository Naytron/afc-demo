using './main.bicep'

param environment = 'prod'
param owner = 'platform-team'
param costCenter = 'demo'
param acrLoginServer = 'afcacrplatformebad4aa3.azurecr.io'
param containerImage = 'afcacrplatformebad4aa3.azurecr.io/afc-api:prod'
param acrResourceId = '/subscriptions/ebad4aa3-a0cd-4231-a343-b690479b1a67/resourceGroups/rg-afc-platform/providers/Microsoft.ContainerRegistry/registries/afcacrplatformebad4aa3'
