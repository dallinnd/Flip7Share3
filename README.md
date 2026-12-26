# Flip 7 Sync

A shared scorekeeper for the physical Flip 7 card games. Host a game and select Original Flip 7 or With a Vengeance. Everyone joining uses the host's version automatically. Existing games that do not specify a version use Original rules.

## With a Vengeance

Select the cards in your current hand. Lucky 13 is a separate button from the regular 13. Unlucky 7 clears your other cards after confirmation. Tap a negative modifier once for one card, twice for two, and a third time to remove both. A zero warns that the round scores zero unless you Flip 7. Bust is a manual toggle; tap it again to correct an accidental bust.

Resolve all action cards with the physical deck. Players who have submitted can choose Edit Score, change their cards and submit again until the host advances the round. Submit after the group has resolved the round. The app alerts players when a Flip 7 is recorded, but does not deal cards, enforce turns or resolve actions automatically. Standard With a Vengeance rules are supported; optional Brutal Mode is not included.

## Publishing

Upload the files in this folder together to your existing static website or GitHub Pages repository. Keep `scoring.mjs` next to `app.js`. Your existing Firebase Realtime Database configuration is retained. Test hosting and joining with multiple devices and verify that your existing Firebase rules permit the new `edition`, `liveHand`, and `gameRevision` fields. As with the previous version, the app requires Firebase access to sync.

The built-in scoring tests can be run with Node.js: `node --test tests/scoring.test.mjs`.
