# UI notes

What people noticed, what was fixed on 25 December 2026, and what is left. The user approved the feel of these fixes the same day. What came after that, the + Add button and everything in it, is waiting for approval.

## Fixed
From the comparison and the user:
- **Too little to customize** (the user's worst point). Paths can be bent, each step has its own feel and length, elements can stretch, and there is blur, corners, color and more than one element.
- **Pauses were removed without saying so.** Adjust now says "2 pauses removed. Keep them?" with a button, and it's no longer under More.
- **Separate steps became one curve.** Steps with a corner between them stay separate, even without their pauses.
- **Size and angle only changed while something moved.** The bar now has room before and after the movement.

Seen while building:
- Dragging the element in Adjust did nothing. When paused, it bends the path.
- Handles covered small elements. They now sit outside the element.
- Nothing said that holding a handle while it plays records it, or that double-clicking reaches something inside. Both are now said on screen.
- Saved takes could only be opened by address. "Open the last one" opens the latest.

With + Add:
- **More is gone.** Adjust has one new button, + Add. A control appears only after you add it, as a chip, and only one is open at a time.
- **Color in Motion** was off by up to 49 of 255 halfway through. Now it's off by 1 at most.
- Undo in Set the start moves the element back on the page.
- A saved group with a turned element opens with the right elements.

## Limits to know
- CSS can't remove an element after its exit. The code has the line of script that does, and the Code control says so before you copy.
- Motion needs the element inside `AnimatePresence` for its exit. The code says so.
- An exit can't repeat. A bounce at the end of an entrance becomes a wind-up at the start of its exit, not the exact bounce backwards.
- Strength leaves fades, opacity, reveals, colors and whole turns as they are.
- The entrance, the exit and every element of a group share one pivot.

## Left
- A pause in the middle of a straight slide still joins into one smooth slide when pauses are removed. Only corners keep steps apart.
- The outline with the handles moves, turns and grows with the element, but doesn't tilt or skew with it.
- With many chips the panel gets a second row of them.
- The round handle can still land on top of something else on the page.
- Grabbing a handle on a moving element is fiddly when the animation is short.
- The + Add list opens above the bar and can cover the element while it's open.
- With a bouncy movement the bar runs until the bounce has settled, so halfway along the bar isn't halfway through the visible movement.
- Only the latest take can be opened from the page. Older ones still need `?take=name`.
- Only tested in Chromium.

## Don't bring back
Option, separate recording keys and a multi-row track panel. The user found them unintuitive.
