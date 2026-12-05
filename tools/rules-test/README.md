# Security rules test

Checks `database.rules.json` against a local Firebase emulator: normal play must be allowed, rating and stat cheats must be refused. Nothing touches the real database.

Needs Java 17 or newer. From this folder:

```
npm i --no-save firebase-tools @firebase/rules-unit-testing firebase
npx firebase emulators:exec --only database --project demo-chess "node rules.mjs"
```

It ends with `N passed, 0 failed`. Run it after any change to `database.rules.json`.
