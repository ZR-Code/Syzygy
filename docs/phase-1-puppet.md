**Verdict: UNCLEAR.** Syzygy beat the sliders in 2 of 3 animations, but automated prompting in only 1 of 3. It needed 2 of 3 against both.

# Phase 1: act out an animation, get the code

2026-12-25. Tested version: tag `puppet-test-1`, not changed during the test.

"Automated prompting" means two Claude sessions, one describing the animation and one building it. It was not a person prompting. The test is small: one person, one judge and three animations.

## Results

A friend ranked the three copies of each animation against the original, without names. 1 is closest.

| Animation | Method | Rank | Time | Measured error |
|---|---|---|---|---|
| **Notification** (movement only) | Syzygy | 3 | 30.4 s | 22.6 px |
| | Sliders | 2 | 9.6 s | 150.7 px |
| | Automated prompting | **1** | 72 s | 5.7 px |
| **Logo** (several steps, shrinks on the way) | Syzygy | **1** | 18.4 s | 139 px |
| | Sliders | 3 | 38.6 s | 141.4 px |
| | Automated prompting | 2 | 136 s | 14.3 px |
| **Card** (curved, leans on the way) | Syzygy | 2 | 42.8 s | 99.2 px |
| | Sliders | 3 | 17.4 s | 149.6 px |
| | Automated prompting | **1** | 169 s | 17.8 px |

Measured error is how far the element's four corners are from where the original has them at the same moment, averaged over the animation. It punishes wrong timing as well as a wrong path. It was set up as information only and does not count towards the verdict.

The marks were set before the six attempts and not changed: PROMISING needed at least 2 of 3 against both, UNCLEAR is that against only one, WEAK is anything else. Ties don't count as wins; there were none.

### How far to trust this
- **The verdict hangs on the Logo.** If the friend had put the sliders ahead of Syzygy there, it would be WEAK. The two were almost equally far from the original (139 and 141.4 px).
- **The ranking and the measurement disagree twice.** Syzygy's Logo was ranked first although automated prompting was about ten times closer. Syzygy's Notification was ranked last although it was much closer than the sliders.
- **The ranking was quick.** All three were ranked within about a minute and a half of the last attempt, at most. For two of them the ranking is A, B, C in the order shown on screen. That can happen by chance, and nothing shows it was wrong, but it is a reason to be careful.
- **By measurement alone the verdict would be the same:** Syzygy was closer than the sliders in 3 of 3 (the Logo barely) and closer than automated prompting in 0 of 3.
- **The attempts were short.** They took 10 to 43 seconds of the 120 allowed, and both practices were skipped. Syzygy took 91.6 s in total, the sliders 65.6 s. All three slider attempts have the same length, 800 ms, and none uses a size change.

## What the user said
- Would you use this in your next project? **Yes**, because "it allows for unique animations".
- Best: "Smooth/easy to follow UI".
- Worst: "Not to much customizability in terms of what you can do with the animations".
- "The UI got in my way" was not ticked in any of the six attempts, and no notes were left.

## What Syzygy misunderstood, and why

Each saved take was opened again in the tested version, and the raw hand movement and other settings were measured the same way. These extra numbers explain the result. They did not change it.

| Animation | The hand itself | Syzygy's result | Best other setting tried |
|---|---|---|---|
| Notification | 40.4 px | 22.6 px | 5.9 px, without the added bounce |
| Logo | 68.3 px | 139 px | 70.1 px, with pauses kept |
| Card | 149.5 px | 99.2 px | none better |

- **Logo: Syzygy lost the steps.** The user did drop the logo, wait, slide it and then lift it. Syzygy removes pauses unless told otherwise, so 2.20 s became 1.24 s, and the drop and the slide ran together into one curve. Keeping the pauses halves the error. The switch is under More. This is the clearest mistake: a wait between two steps was treated as hesitation.
- **Notification: the reading was good, the bounce was not.** The Snappy version alone was 5.9 px from the original, about as close as automated prompting. The bounce slider was then set to 0.42, and the original has no bounce. Nothing in Syzygy shows the original next to the result, so this was easy to miss.
- **Card: the movement itself was different.** The original rises above its resting place and comes down into it. The hand came up to the resting place and hardly passed it. The card was also tilted from the start, while the original starts straight and leans halfway. Syzygy can do that with a pose, but no pose was added. Bounce was set to 0.34 here as well.
- **Logo size:** the original starts at 1.8 times its size. Neither the Syzygy nor the slider attempt changed the size.

So one of three errors came mainly from Syzygy's reading. The others came from what was acted out or set. A tool that only works when everything is acted out exactly still has a problem, though.

## A limit found on the way
Syzygy can't change size or angle before a movement starts or after it ends. Two of the first six animations, a Logo and a Menu, needed that. They were replaced before testing, because every method had to be able to make every animation. **So this test hides that weakness.** The Logo that was drawn is a replacement.

It is at the top of the list in [ui-notes.md](ui-notes.md), with what the attempts showed.

## What changed after each feedback round
1. **Position only.** Dragging felt immediate. Pauses are now removed by default, with a switch to keep them. That default is what hurt the Logo.
2. **Size, rotation and fades** were recorded with separate keys and tracks. Not approved: unintuitive.
3. **"Whatever I grab leads, and everything else follows."** Handles, a set start and one performance. Not approved: size and angle had to be changeable at any moment.
4. **Three steps (Set the start, Perform, Adjust)** with poses on one play bar. Feel approved and frozen. The UI was left for later.

## Example of exported code
The Logo from the test, exactly as Syzygy exports it for Motion:

```tsx
// The logo comes in from the right along a curve.
import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";

const moves = {
  initial: { x: 440, y: -42 },
  animate: { x: 0, y: [-42, 32, 0] },
  transition: {
    x: { duration: 1.24, ease: [0.35, 0, 0, 0.6] },
    y: {
      duration: 1.24,
      times: [0, 0.81, 1],
      ease: [[0.17, 0.66, 0, 1], [0.56, 0, 0.53, 0.27]],
    },
  },
  // Keeps the movement exact. Without this, Motion simplifies it to a few straight lines.
  onUpdate: () => {},
} satisfies HTMLMotionProps<"div">;

export function LogoMotion(props: HTMLMotionProps<"div">) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      {...(reduced ? { initial: false, animate: { x: 0, y: 0 } } : moves)}
      {...props}
    />
  );
}
```

The lost wait is visible here: `x` starts moving at once instead of after the drop.

## How the test was run

**It was shortened.** The plan was 6 animations, 3 methods and 18 attempts by hand. That was too much for one person, so it became 3 animations and 6 attempts of up to 2 minutes, with the prompting done by Claude sessions. It is too small for a GO.

It was shortened before anything was ranked or measured, but not before any attempt existed. The user had already done three practices and three attempts in the longer test, all on one animation, the Dialog. Those were never ranked or measured, are not used here, and the Dialog was not drawn. They did give the user some practice.

**The draw** was made once by a script with a fixed seed, before anyone looked at the old attempts: one with movement only, one with several steps, one that changes size or angle. Nothing was swapped afterwards.

**Automated prompting:**
- For each animation one fresh Opus 5.6 session saw only a recording and described it in everyday words. Another built it from those words only. There were at most two rounds of corrections; 1, 2 and 2 were used. The describing session called only the Notification right at the end.
- Claude can't play video, so it saw evenly spaced frames with a small dial showing the pace.
- It may be better than ordinary prompting: it compared both animations frame by frame and had no 2-minute limit. It may also be worse than a skilled person. This test can't tell.
- The first run was thrown away. The test player showed every copy at rest for one frame, and corrections were spent on that. All three were run again with new sessions after the fix.

## Not tested
- A real person prompting, more than one user, or more than one judge.
- Any browser other than Chromium, touch, or another window size.
- Real projects. All animations were on Syzygy's own demo page.
- Size or angle changes before or after a movement, as said above.
- Whether keeping pauses by default would be better overall. It helps this one take, which is not enough to know.

## Decisions made
- The friend's ranking alone decides the verdict, as agreed, even where the measurement disagrees.
- Nothing in Syzygy was changed after the attempts, including the pause default.
- The animations, takes, recordings and test pages stay out of this repository.
