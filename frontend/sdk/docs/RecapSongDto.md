
# RecapSongDto


## Properties

Name | Type
------------ | -------------
`name` | string
`artistName` | string
`imageUrl` | string

## Example

```typescript
import type { RecapSongDto } from ''

// TODO: Update the object below with actual values
const example = {
  "name": Killer Queen,
  "artistName": Queen,
  "imageUrl": null,
} satisfies RecapSongDto

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as RecapSongDto
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


