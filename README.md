![Syzygy](assets/banner.png)

# Syzygy

**Don't describe the animation. Perform it.**

Grab something on a web page, move it the way it should animate, and get clean animation code. Syzygy works out what you meant from an imperfect hand movement, then writes it for Motion for React and plain CSS, with a short note your coding agent can reuse.

**Status: prototype.** It works on one demo page and records movement, size, rotation and fades.

## Try it

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5180.

Whatever you grab leads, and everything else follows.

1. Hold **Option** and click something. Handles appear on it.
2. Set how it begins: move it, resize it, tilt it, or switch on **Fade**. Nothing is recorded yet.
3. Press **Enter**, then act it out. Move it into place, pull a corner or turn the round handle. Size, tilt and fade return to normal in step with your hand.
4. To add a pop or a wobble, hold a handle while the animation replays. Only that part changes.
5. Pick a version with **1**, **2** or **3**, adjust Speed and Bounce, and copy the code. **Edit start** changes how it begins and keeps your performance.

**P** keeps or removes pauses, when there are any. They are removed at first. **R** acts it again, **Escape** cancels, **⌘Z** undoes.

Everything runs on your computer. Syzygy calls no AI and sends nothing out. Your takes are saved in `.syzygy/takes`, and a button deletes them.

## Checks

- `npm test`: what Syzygy understands, whether exported code matches the preview and respects reduced motion, and layers with every combination
- `npm run test:flow`: both browser flows, while `npm run dev` is running
- `npm run tune`: understanding on generated imperfect hand movements

These catch faults. They don't show how it feels to use.

## License

MIT
