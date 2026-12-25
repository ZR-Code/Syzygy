![Syzygy](assets/banner.png)

# Syzygy

**Don't describe the animation. Perform it.**

Grab something on a web page, move it the way it should animate, and get clean animation code. Syzygy works out what you meant from an imperfect hand movement, then writes it for Motion for React and plain CSS, with a short note your coding agent can reuse.

**Status: prototype.** It works on one demo page, and only for movement across the page. No size, rotation or fading yet.

## Try it

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5180.

1. Hold **Option** and drag something to where its movement begins.
2. Grab it again and act out the movement. Go as slowly as you like.
3. Pick a version with **1**, **2** or **3**, adjust Speed and Bounce, and copy the code.

**P** keeps or removes pauses, when there are any. They are removed at first. **R** acts it again, **Escape** cancels, **⌘Z** undoes.

Everything runs on your computer. Syzygy calls no AI and sends nothing out. Your takes are saved in `.syzygy/takes`, and a button deletes them.

## Checks

- `npm test`: what Syzygy understands, and whether the exported code matches the preview and respects reduced motion
- `npm run test:flow`: the whole flow in a browser, while `npm run dev` is running
- `npm run tune`: understanding on generated imperfect hand movements

These catch faults. They don't show how it feels to use.

## License

MIT
