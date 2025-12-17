# Mute Indians on LinkedIn Extension

Tired of LinkedIn being overrun with AI-generated images of towering tech stacks and endless frontend vs backend memes? This extension mutes posts from Indians, as that's where most of the slop originates.

## How it works

- Loads a list of common Indian names from `Indian_Names.csv`.
- Builds a set for fast matching.
- Searches the LinkedIn feed for post containers using selectors like `div.feed-shared-update-v2[role="article"]`.
- For each post, extracts the author name from elements like `.update-components-actor__title span[aria-hidden="true"]`.
- Checks if any word in the author name matches the name set (partial match).
- If matched, removes or highlights the post (depending on mode).
- Uses a MutationObserver to handle dynamically loaded posts.

## Disclaimer

This is a joke extension. Use at your own risk. No offense intended.
