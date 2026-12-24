# Frozen test list

Syzygy is being tested on 8 active open-source web apps. The apps, up to 5 actions in each, and the scoring rules were fixed before any testing or building.

The names stay private so that nobody learns about a real bug here before the project does. This is the SHA-256 of the frozen file, which starts with a random salt:

    503ac7fbf0eb8bce168b9d7c312170161430ee00c50a701f67894b63e741b6fe

## The rules that decide what happens next

Two setups get the same app, the same list of actions and 15 minutes: (A) a fresh coding agent without Syzygy, and (B) a fresh coding agent with the prototype. A separate agent then tries to reproduce every claimed bug from a clean start. Only reproduced bugs count.

Work continues only if all three are true:

1. At least 3 of the 8 apps have a reproduced bug.
2. B finds at least 3 reproduced bugs that A missed, or at least as many as A in half the time or less.
3. At most 1 in 4 of B's CONFIRMED findings is wrong.
