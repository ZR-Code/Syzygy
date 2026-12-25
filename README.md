![Syzygy](assets/banner.png)

# Syzygy

**Don't describe the animation. Perform it.**

Grab something on a web page, move it the way it should animate, and get clean animation code. Syzygy works out what you meant from an imperfect hand movement, then writes it for Motion for React and plain CSS, with a short note your coding agent can reuse.

**Status: prototype.** It works on one demo page, for one element or several that move alike. It covers movement, shape, looks, timing, matching exits and groups. Tested in Chromium only so far.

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
   - Holding a handle while it plays performs the change live.
5. If you paused while performing, Syzygy says so and asks whether to keep the pauses.
6. **+ Add** is a searchable list with everything else. What you add becomes a chip: click it to change it, or remove it. Any number can be clicked and typed.
   - **Shape:** size, angle, stretch, skew, 3D tilt and the pivot
   - **Look:** fades, opacity, reveal, shadow, blur, corners and color
   - **Timing:** exact duration, delay, repeat (also back and forth) and bounce
   - **Whole animation:** a matching exit, strength, more elements in the order you choose, and one of them on its own
   - **Code:** Motion, CSS or a note for an agent
7. Pick a version and press **Copy code**.

You can go back to any step without losing your work.

Everything runs on your computer. Syzygy calls no AI and sends nothing out. Your takes are saved in `.syzygy/takes`, and a button deletes them. To open one again, add `?take=` and its file name without `.json` to the address.

## Checks

- `npm test`: what Syzygy understands, whether exported code matches the preview and respects reduced motion, layers with every combination, and steps, bends, before and after, effects, exits and groups
- `npm run test:flow`: the browser flows, while `npm run dev` is running
- `npm run tune`: understanding on generated imperfect hand movements

These catch faults. They don't show how it feels to use.

## License

MIT
