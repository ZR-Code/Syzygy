![Syzygy](assets/banner.png)

# Syzygy

**Don't describe the animation. Perform it.**

Grab something on a web page, move it the way it should animate, and get clean animation code. Syzygy works out what you meant from an imperfect hand movement, then writes it for Motion for React, plain CSS and GSAP, with a short note your coding agent can reuse.

**Status: prototype.** It works on one demo page, for one element or several that move alike. It covers movement, shape, looks, timing, matching exits and groups. It is tested in the engines of Chrome, Firefox and Safari (Chromium, Firefox and WebKit, through Playwright), not yet in Safari itself.

## Try it

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5180.

1. Press **Animate** and click something on the page.
2. **Set the start:** drag it to where it should begin. Resize or turn it too, if it should begin that way.
3. **Perform:** drag it into place, the way it should move. Or pull a corner, or turn the round handle.
4. **Adjust:** pause anywhere to change that moment.
   - Drag it to bend its path, or resize, stretch or turn it. Each change is a dot on the bar that you can drag or delete.
   - Pause in **before** or **after** to change it before it moves or after it lands, such as a squash or a wobble.
   - Give each step its own feel and length.
   - Wiggle a handle while it's paused, or hold it while it plays, to record the change.
5. If you paused while performing, Syzygy says so and asks whether to keep the pauses.
6. **+ Add** is a searchable list with everything else. Point at an effect to try it on the element. What you add becomes a chip: click it to change it, or remove it. Any number can be clicked and typed. **Hover or press** adds something more once it has arrived, so one element can have both. **When it plays** lets it wait for the mouse, a press, scrolling into view, or opening and closing. **Word by word** animates a headline by its words or letters. **Save to use again** keeps the animation under a name, in this browser only. Whatever you pick next, you can use it there instead of acting it out.
   - **Shape:** pop, wobble, size, angle, 3D tilt, stretch, skew, the pivot and overall strength
   - **Timing:** exact duration, bounce, delay, repeat (also back and forth) and a matching exit
   - **Looks:** fades, color and gradients, blur, shadow, corners, reveal and opacity
   - **Groups:** more elements in the order you choose, and one of them on its own
   If the panel is in the way, **Hide** makes it a small bar. It also fades while you drag, and goes to the top when it would cover the element you picked.
7. Pick a version and copy the code. **Show code** has React, CSS, GSAP and a note for an agent.
8. Click anything else to animate it too. Every element keeps its animation.

You can go back to any step without losing your work.

## The demo

```sh
npm run demo
```

This builds the page as a folder of plain files, `dist/`, and opens it at http://127.0.0.1:5190. It needs no server of its own, no account and nothing to install. It has no tracking, and the page itself forbids every connection. Your last recording and the animations you save stay in the browser. It needs a mouse or trackpad and a window at least 1150 px wide.

With `npm run dev`, everything runs on your computer. Syzygy calls no AI and sends nothing out. Your takes are saved in `.syzygy/takes`, and a button deletes them. To open one again, add `?take=` and its file name without `.json` to the address.

## Checks

- `npm test`: what Syzygy understands, whether exported code matches the preview and respects reduced motion, layers with every combination, and steps, bends, before and after, effects, exits and groups
- `npm run test:flow`: the browser flows, while `npm run dev` is running
- `npm run test:demo`: the built demo in all three engines, from the first click to the copied code, and that nothing gets out
- `BROWSER=firefox` or `BROWSER=webkit` in front of the first two runs them in that engine. `npx playwright install firefox webkit` gets them
- `npm run tune`: understanding on generated imperfect hand movements

These catch faults. They don't show how it feels to use.

## License

MIT
