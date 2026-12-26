![Syzygy](assets/banner.png)

# Syzygy

**Don't describe the animation. Perform it.**

Drag something on a web page the way it should move, and copy clean animation code for React (with Motion), CSS or GSAP. Syzygy works out what you meant from an imperfect hand movement.

**[Try the demo](https://zr-code.github.io/Syzygy/)** in Chrome, Safari or Firefox, with a mouse or trackpad. There is nothing to install and no account. What you make stays in your browser.

![A card is dragged to the left, then dragged back the way it should arrive. It plays again by itself, and the code is copied.](assets/clip.webp)

One element can have an entrance, a hover, a press and an exit. You can add effects like a 3D tilt, a bounce or a color, or a ready-made style like Drop, Swing or Shake, animate several elements together, and bring in a headline word by word.

**This is a prototype.** It works on one demo page, not on your own site yet.

## Known limits

**The page**
- It needs a mouse or trackpad and a window at least 1150 px wide. It doesn't work on phones.
- From the page you can only open your latest recording. Clearing the browser's data deletes it, and the animations you saved too.
- With many effects the panel gets a second row, and the list of all effects can cover the element. Both let the animation show through while it moves.

**What it understands**
- If you pause in the middle of a straight slide and leave the pauses out, the slide becomes one smooth movement. Syzygy asks whether to keep them.
- With a lot of bounce, the bar runs until everything is completely still, which is longer than the movement you notice.

**The code**
- **CSS** can't notice a mouse, a press, scrolling or a button by itself, can't split text into words, and can't remove something after its exit. The copied code has a short script for that.
- **CSS** with an entrance and a hover or press, or with a hover and a press, moves in Chrome 85, Safari 16.4, Firefox 128 and later. So does a gradient that changes. Older browsers change at once.
- **CSS** with only a hover or only a press finishes the movement before it goes back. Motion and GSAP turn round halfway.
- **Motion** needs the element inside `AnimatePresence` for an exit. **GSAP** needs the `gsap` package, which has its own license.
- An entrance finishes before a hover or a press begins. With a springy entrance, Motion can start up to about 0.3 s late.
- A hover that repeats forever stops when a press changes the same thing. It starts again when the mouse comes back.
- For the keyboard, the element or something in it has to be able to get focus, like a button or a link.
- Text that comes in word by word can't have a hover or a press as well. An entrance that repeats forever can't have them either.
- A gradient is straight or circular for the whole animation. It covers a background picture.
- Distances are in pixels, so an animation made for a wide page may need smaller numbers on a phone.

**Testing**
- It is tested automatically in the engines of Chrome, Firefox and Safari. The copied code can differ from the preview by up to 2 px.

## Run it yourself

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5180. Everything runs on your computer: Syzygy calls no AI and sends nothing out. Recordings are saved in `.syzygy/takes`. `npm run demo` builds the online version and opens it at http://127.0.0.1:5190.

`npm test` checks the exported code against the preview, `npm run test:flow` goes through the page in a browser while `npm run dev` is running, and `npm run test:demo` checks the built demo in all three engines.

## License

MIT
