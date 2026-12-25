
# StartGameDto


## Properties

Name | Type
------------ | -------------
`playlistId` | string
`trackGroupId` | string
`fameTier` | [FameTier](FameTier.md)
`mode` | string
`timezone` | string

## Example

```typescript
import type { StartGameDto } from ''

// TODO: Update the object below with actual values
const example = {
  "playlistId": null,
  "trackGroupId": null,
  "fameTier": null,
  "mode": null,
  "timezone": America/New_York,
} satisfies StartGameDto

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as StartGameDto
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


