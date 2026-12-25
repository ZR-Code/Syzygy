# First-time check

A fresh AI session got the running page in a browser, with no code, docs or explanation, and six tasks. Every action was recorded with a screenshot, and the counts below were checked against that record.

**An AI session isn't a real person.** This finds confusing spots early. It says nothing about whether people like Syzygy, and it doesn't count as the test with five developers. It was one session per version, so small differences mean little.

## 25 December 2026, Batch 1

| Task | Wrong actions before | After | All actions before | After |
|---|---|---|---|---|
| Slide a card in | 0 | 0 | 5 | 5 |
| Make a button pop, then wobble | 4 | 2 | 19 | 14 |
| Add a gradient that changes color | 1 | 0 | 13 | 11 |
| Give a card a 3D tilt | 2 | 0 | 11 | 3 |
| Menu items one after another | 0 | 0 | 11 | 6 |
| Copy the code | 0 | 0 | 1 | 2 |
| **Together** | **7** | **2** | **60** | **41** |

Both sessions finished every task without help. A wrong action is a click, drag or search that didn't do what the session expected.

| What went wrong | What changed |
|---|---|
| Clicking another element did nothing, and Close threw the animation away | A click goes to it, and every element keeps its animation |
| Pointing at a row made the + Add list jump, so the wrong effect was added | Only the arrow keys scroll it. Pointing at an effect tries it on the element |
| Wiggling a paused handle kept one still moment | It is recorded from that moment |
| Searching "gradient" found nothing | It finds Color |
| Nothing said how the other menu items could follow | "Animate the other 3 too" |
| "Close" was a button and a version, and nothing said what kind of code is copied | The version is called Natural, and the button says "Copy React code" or "Copy CSS" |

Fixed after the second session, so not checked by one yet: Pop and Wobble by name, pulling something tiny back to exactly its normal size, and clearer words for the gradient, the group and the code.

## 25 December 2026, Batch 2

The same six tasks and four new ones, with two more fresh sessions. The second one tried the version with the first one's problems fixed.

| Task | Wrong actions, first | Second | All actions, first | Second |
|---|---|---|---|---|
| The six tasks from Batch 1, together | 0 | 0 | 30 | 32 |
| Lift the card only while the mouse is on it | 1 | 1 | 13 | 17 |
| Make the headline's words appear one after another | 0 | 0 | 10 | 10 |
| Name an animation and use it on another element | 1 | 0 | 9 | 6 |
| Copy the code for GSAP | 0 | 0 | 3 | 3 |
| **Together** | **2** | **1** | **65** | **68** |

Both finished every task without help. Each noted 6 hesitations and 3 unclear words.

| What went wrong | What changed |
|---|---|
| **On hover** turned the card's entrance into the hover, in both sessions | It says so, and that undo keeps the entrance. **Not solved:** one element can't have an entrance and a hover at once |
| Saving was only found by searching | It is always in sight at the foot of + Add |
| "Recordings" sounded like saved animations | It is called "Delete recordings" |
| "Copied" didn't say what | "Copied: 4 × menu item" |

Fixed after the last session, so not checked by one: the + Add list could be cut off at the top and didn't show that it scrolls, an effect that was only pointed at said "Added", Redo appeared where Undo had been, and nothing said that the previous element's animation was kept.
