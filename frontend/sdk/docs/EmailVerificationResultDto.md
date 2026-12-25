
# EmailVerificationResultDto


## Properties

Name | Type
------------ | -------------
`verified` | boolean
`signInFirst` | boolean

## Example

```typescript
import type { EmailVerificationResultDto } from ''

// TODO: Update the object below with actual values
const example = {
  "verified": false,
  "signInFirst": false,
} satisfies EmailVerificationResultDto

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as EmailVerificationResultDto
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


