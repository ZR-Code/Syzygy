# UI notes

What people noticed, what was fixed on 25 December 2026, and what is left. The user hasn't approved these fixes yet.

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

## Left
- A pause in the middle of a straight slide still joins into one smooth slide when pauses are removed. Only corners keep steps apart.
- Elements added with "Add others" copy the same animation. They can't each have their own.
- Color can look slightly different halfway through in Motion than in the preview. Start and end colors match, and CSS matches throughout.
- The round handle can still land on top of something else on the page.
- Grabbing a handle on a moving element is fiddly when the animation is short.
- Below about 1420 px wide, More opens above the bar and can cover the element.
- With a bouncy movement the bar runs until the bounce has settled, so halfway along the bar isn't halfway through the visible movement.
- Only the latest take can be opened from the page. Older ones still need `?take=name`.
- Only tested in Chromium.

## Don't bring back
Option, separate recording keys and a multi-row track panel. The user found them unintuitive.
