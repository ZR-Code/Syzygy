# UI notes

What people noticed, what was fixed on 25 December 2026, and what is left. The user approved Batch 1 the same day, on the condition of gradients and an interface that explains itself. How that was checked is in [first-time-check.md](first-time-check.md).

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

After the first-time check:
- Clicking another element goes to it. Nothing is lost by that, or by Close. **Start over**, at the foot of + Add, takes an animation away.
- The panel always says what is selected and whether a change touches the start, one moment, the end or the whole animation.
- Every chip shows its value. There is one blue button in each step.
- The color an element gets under the mouse is no longer taken for its own.
- Turning something by hand after its Angle was removed works again.

## Limits to know
- A gradient is straight or circular for the whole animation, because one can't blend into the other.
- In CSS a changing gradient needs Chrome 85, Safari 16.4 or Firefox 128. Older ones show it without blending. The code control says so before you copy.
- A gradient on words leaves icons in their own color, and a shadow shows through the words. A gradient covers a background picture.
- CSS can't remove an element after its exit. The code has the line of script that does, and the Code control says so before you copy.
- Motion needs the element inside `AnimatePresence` for its exit. The code says so.
- An exit can't repeat. A bounce at the end of an entrance becomes a wind-up at the start of its exit, not the exact bounce backwards.
- Strength leaves fades, opacity, reveals, colors and whole turns as they are.
- The entrance, the exit and every element of a group share one pivot.
- **An entrance and a hover (or a press) on one element:** both first-time users looked for this. **+ Add → Hover or press** keeps the entrance and adds a small lift, which can be changed or performed again. A hover can get an **Entrance** the same way, and choosing **On hover** for an entrance offers to keep both.
- One thing at a time: it arrives first, then it answers, also when the mouse was there early. When the mouse leaves it goes back to where the entrance ended. The preview and all formats do the same. CSS finishes each part before the next. Motion can notice up to about 0.3 s late that a springy entrance is over.
- Not together yet: word by word with a hover, an entrance that repeats forever with a hover, or a hover and a press on one element.
- **When it plays:** CSS can't notice the mouse, a press, scrolling or a button by itself. The code has the lines of script that do, and says so before you copy.
- **GSAP:** plain JavaScript for pages without React, and it turns round halfway like Motion. It needs the `gsap` package, which is free but has a license of its own. Syzygy only uses it in its tests. Tested in Chromium with the same animations as the other two.
- **Save to use again:** it keeps the animation, not the elements: other elements that joined in and changes to a single one are left out. Distances stay the same number of pixels. What was used is a copy, so changing the saved one later doesn't change it. Undo never removes a saved one, so deleting asks first.
- **Word by word:** only for text by itself, such as a headline: not a button with an icon, a card, or several elements at once. Paused, all words show the same moment, and the handles are around the whole text. In the code the text has to be plain text. CSS can't split it, so the code has the script that does, and says so before you copy.
- When the mouse leaves early, the preview and Motion turn round at once, from wherever the element is. CSS finishes first and then goes back.
- What moves away from under the mouse needs a box around it that stays in place. The Motion code brings that box along, and the CSS says to add it.
- In a group, "on hover" and "on press" work for each element by itself, so there is no order or spacing.

## Out of the way
The user asked how to hide the panel when it covers an element.
- **Hide** makes the panel a small bar with play, the element's name and **Show panel**. The handles on the page keep working, and the bar takes you through the steps.
- The panel fades while something on the page is dragged.
- It goes to the top when it would cover the chosen element at the bottom. That is decided once per element, so it doesn't jump while it is used. An element tall enough to be under both places stays partly covered: Hide is for that.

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
