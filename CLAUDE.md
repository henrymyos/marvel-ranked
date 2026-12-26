# Marvel Ranked

Static site with no build step; see `README.md`. Run `node --test` before merging to main.

## Threat model

- **Who can reach it:** anyone; it's a public static site and a public repo, with no server, accounts or secrets. "Signing in" only picks which board this browser shows; it isn't security.
- **Protect first:** the boards in localStorage. No link, paste, update or name change may replace or empty one unless the user confirms it or can undo it.
- **Signed out:** no saved board, name, friend's list or score from this browser may show. Read and write through `store`, which is empty then; `disk` is only for the name and the old signed-out board.
- **Untrusted input:** share links and pasted codes. Decode them only with `decodeShare`, keep only known titles and valid ratings (`cleanBoard`) and names that match `VALID_USER`, and `esc()` any outside text before it goes into `innerHTML`.
- **Privacy:** never commit a friend's rankings or name; only Henry's own list (`HENRY`) is published.
- **Accepted, don't flag:** anyone using the same browser can open any board on it, and a share link can carry made-up ratings.
