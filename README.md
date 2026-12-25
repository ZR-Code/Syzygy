![Syzygy](assets/banner.png)

# Syzygy

**Don't describe the animation. Perform it.**

Grab something on a web page, move it the way it should animate, and get clean animation code. Syzygy works out what you meant from an imperfect hand movement, then writes it for Motion for React and plain CSS, with a short note your coding agent can reuse.

**Status: prototype.** It works on one demo page, for one element or several that move alike. It covers movement, size, stretching, rotation, fades, blur, corners and color. Tested in Chromium only so far.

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
   - Give each step its own feel and length, or add blur, corners or color.
   - Holding a handle while it plays performs the change live.
5. If you paused while performing, Syzygy says so and asks whether to keep the pauses.
6. **Add others** gives more elements the same animation, one after another.
7. Pick a version and press **Copy code**. Speed, bounce, fades and CSS are under **More**.

You can go back to any step without losing your work.

Everything runs on your computer. Syzygy calls no AI and sends nothing out. Your takes are saved in `.syzygy/takes`, and a button deletes them. To open one again, add `?take=` and its file name without `.json` to the address.

## Checks

- `npm test`: what Syzygy understands, whether exported code matches the preview and respects reduced motion, layers with every combination, and steps, bends, before and after, effects and groups
- `npm run test:flow`: the browser flows, while `npm run dev` is running
- `npm run tune`: understanding on generated imperfect hand movements

These catch faults. They don't show how it feels to use.

## License

MIT
