# UI problems to fix later

The feel is approved. The screen still needs work, and nothing here has been changed since the version that was tested.
Each note says who noticed it. Notes from the comparison attempts go at the bottom.

## Fix next
- **Size and angle only change while something moves.** Syzygy can't change them before a movement starts or after it ends, so "grow in place, then move" and "land, then sway straight" can't be made. It drops the wait before a movement, and the last pose always sits where the movement ends. Two of the six comparison animations were replaced because of it.

## Said by the user
- The UI still needs work overall. (After trying the poses version.)
- Earlier versions weren't intuitive: Option, separate recording keys and a multi-row track panel. Don't bring them back.

## Seen while building and testing
- Handles cover small elements. On the "Listen live" button the corners and round handle hide the text around it.
- The round handle can land on top of something else on the page.
- Grabbing a handle on a moving element is fiddly when the animation is short.
- Nothing on screen says that holding a handle while it plays records it live.
- In Adjust, dragging the element itself does nothing except show a sentence. Someone may expect it to change the path.
- Double-clicking to reach something inside (the cover in the card) isn't shown anywhere.
- Below about 1420 px wide, More opens above the bar and can cover the element being adjusted.
- With a bouncy movement the bar runs until the bounce has settled, so halfway along the bar isn't halfway through the visible movement.
- Saved takes can only be opened by address (`?take=name`), not from the page.

## From the comparison
From the six attempts. "The UI got in my way" was never ticked and no notes were left. Details in [phase-1-puppet.md](phase-1-puppet.md).

Said by the user:
- Best: "Smooth/easy to follow UI".
- Worst: "Not to much customizability in terms of what you can do with the animations".

Seen in the saved takes:
- **A wait between two steps is removed as if it were hesitation.** The Logo was acted out in steps and came back as one curve. The switch that keeps pauses is under More and was not used.
- Bounce was added in two of three attempts where the original had none.
- No attempt used a pose, though the Card leans partway and the Logo shrinks partway.
