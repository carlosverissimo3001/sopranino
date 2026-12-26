
# RecapDto


## Properties

Name | Type
------------ | -------------
`year` | number
`ready` | boolean
`songsToGo` | number
`songsPlayed` | number
`songsNamed` | number
`firstTryWins` | number
`topArtists` | [Array&lt;RecapArtistDto&gt;](RecapArtistDto.md)
`covers` | Array&lt;string&gt;
`firstTrySongs` | [Array&lt;RecapSongDto&gt;](RecapSongDto.md)
`decadeCovers` | Array&lt;string&gt;
`topDecade` | number
`bestDailyStreak` | number
`bestSpeedRun` | number
`roomsPlayed` | number

## Example

```typescript
import type { RecapDto } from ''

// TODO: Update the object below with actual values
const example = {
  "year": 2026,
  "ready": null,
  "songsToGo": null,
  "songsPlayed": null,
  "songsNamed": null,
  "firstTryWins": null,
  "topArtists": null,
  "covers": null,
  "firstTrySongs": null,
  "decadeCovers": null,
  "topDecade": 1980,
  "bestDailyStreak": null,
  "bestSpeedRun": null,
  "roomsPlayed": null,
} satisfies RecapDto

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as RecapDto
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


