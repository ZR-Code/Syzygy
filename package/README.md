# Syzygy

Act out an animation on your own React page, and save the code into the right file.

You pick something on your page, drag it the way it should move, adjust it, and press **Save to my code**. Syzygy shows the exact change and saves it only when you agree.

## What you need
- React 18 or 19
- Vite 7 or 8, with a `vite.config` file
- Node 20.19 or newer

Other setups aren't supported. Syzygy says so and changes nothing.

## Install
1. **Commit your work first**, so that you can always see what changed.
2. In your project's folder:
   ```
   npm install -D ./syzygy-motion-0.1.0.tgz
   npx --no-install syzygy-motion init
   ```
   Use the real path of the package file. `init` shows the change to your Vite config and asks before making it.
3. Start your project as usual, such as with `npm run dev`. If it was running already, start it again. A small **Animate** button appears in the corner.

## Use
1. Press **Animate** and click something on the page. The row of names lets you choose what is around it instead.
2. **Set the start:** drag it to where the movement begins, and press **Next**.
3. **Perform:** drag it the way it should move, at the speed you want, and let go.
4. **Adjust** it if you like. **Play** shows it again.
5. Press **Save to my code**. You see each file and line that changes. Press **Save**, or **Back** to change nothing.
6. The page updates, and the animation plays for real. **Undo save** in the corner puts the files back exactly.

To stop, press the close button or Esc. While Animate is off, your page works as normal.

When Syzygy isn't sure that a save is safe, it doesn't save. It says why, and offers **Copy code** and **Copy note for my agent**, with the file and line.

## Good to know
- A build never contains Syzygy, only the animations you saved.
- If your project has Motion or Framer Motion 12 or newer, animations are saved with it. Otherwise they are saved as CSS, in a new `.animations.css` file next to the component.
- Nothing leaves your computer. There is no account, no AI and no tracking.
- People who ask their system for less motion don't see the animations.

## Remove
1. Take the two parts that `init` added out of your Vite config: the line `import syzygy from 'syzygy-motion';` and `syzygy()` in `plugins`.
2. `npm uninstall syzygy-motion`

The animations you saved stay, and keep working.
