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
   npm install -D ./syzygy-motion-0.1.1.tgz
   npx --no-install syzygy-motion init
   ```
   Use the real path of the package file. (Syzygy isn’t on npm yet.) With pnpm, Yarn or Bun, add it with their own command (`bun add -d`, `pnpm add -D`, and with `-w` as well if the project has a `pnpm-workspace.yaml`). The second line stays the same. `init` shows the change to your Vite config and asks before making it.
3. Start your project as usual, such as with `npm run dev`. If it was running already, start it again. A small **Animate** button appears at the edge of the page, usually in a corner.

**Already have 0.1.0?** Commit your work, run the `npm install` line above with the new file, and start your project again. You don’t need `init` again. Your saved animations stay as they are.

## Use
1. Press **Animate** and click something on the page. The row of names lets you choose what is around it instead. For a menu or a popup, open it first and then press Animate: it stays open.
2. **Set the start:** drag it to where the movement begins, and press **Next**.
3. **Perform:** drag it the way it should move, at the speed you want, and let go.
4. **Adjust** it if you like, or add effects, such as a fade, a bounce, or an answer to the mouse (**Hover or press**). **Play** shows it again.

   **Hover or press** begins small: on hover it grows a little where it is. To lift it as well, remove **Stay in place** and drag it up.

   No movement at all, only a fade or a hover? Press **Pick an effect instead** in step 2.
5. Press **Save to my code**. You see each file and line that changes. Press **Save**, or **Back** to change nothing.
6. The page updates, and the animation plays for real. **Undo save** next to that button puts the files back exactly. After that you can undo the save before it, and so on.

To stop, press the close button or Esc. While Animate is off, your page works as normal.

When Syzygy isn't sure that a save is safe, it doesn't save. It says why, and offers **Copy code** and **Copy note for my agent**, with the file and line.

## What it can save
| | As CSS | With Motion |
|---|---|---|
| When the page loads or the element appears | yes | yes |
| Place, size, angle, stretch, skew, tilt, fade, blur, shadow, corners, reveal, and the ready-made styles | yes | yes |
| Delay and repeat | yes | yes |
| On hover, on press | yes | yes |
| A color | yes | as CSS |
| When it scrolls into view | note | yes |
| A way out, or opening and closing | note | note |
| Word by word, letter by letter | note | note |
| Several elements, one after another | note | note |
| A gradient | note | note |

**Note** means that Syzygy shows the code and a note for your coding agent, and doesn't change your files.

## Good to know
- A build never contains Syzygy, only the animations you saved.
- If your project has Motion or Framer Motion, version 12 to 15, animations are saved with it. Otherwise they are saved as CSS, in a new `.animations.css` file next to the component.
- A save changes the code that draws the element. If that is a list or a component you use in several places, all of them move. Syzygy says so before you save.
- If something comes in with a movement of its own, such as a popup or a card that appears as you scroll, yours takes the place of it. Syzygy says so before you save. That is for movements made with CSS. What Motion animates already can’t be saved, and gives you the note instead.
- To run your project without Syzygy for a while, such as for browser tests, start it with `SYZYGY=off` in front: `SYZYGY=off npm run dev`.
- If your project has Prettier, what is saved is written in its style. With another formatter, run it as usual, once you don’t want to undo any more.
- If something moves on hover or press already, your hover or press takes the place of that. Syzygy says so before you save.
- The place that can be clicked stays where it was, however far your hover or press moves the rest. So clicks at the edges still count, and links and buttons next to it stay free. For that, the saved code adds something invisible to the element (an unused `::before` or `::after`). With Motion, that part goes into an `.animations.css` file next to the component.
- If that can’t be done safely, Syzygy says why and offers **Use a smaller one** before you save. That one grows or shrinks a little where it is.
- Nothing leaves your computer. There is no account, no AI and no tracking.
- People who ask their system for less motion don't see the animations.

## Limits
Syzygy doesn't save, and says why, when:
- **An installed package draws the element**, such as a dialog from a component library. Only simple components of Ant Design, Material UI, Mantine, Chakra UI, Radix Themes, React Bootstrap and reactstrap are known to be safe.
- **The element has an animation that would get in the way**, or a transform or transition that Motion would switch off. In a project with Motion you can then often choose **Save it as CSS instead**.
- **The class names come from somewhere it can't follow**, such as `{...props}` that may bring their own.
- **Your styles for it use an id** (`#menu .item`), and those would win over the saved ones.
- **It is part of a line of text**, or something around it is scaled or turned.
- **The file is generated**, ignored by Git, or outside of the project.

Also good to know:
- What is covered by something else, such as a picture under a see-through layer, can't be picked. Look at the name above the element to be sure which one you have.
- In a project with Motion, saved hover and press code uses the type `any`. A strict linter rule against that reports it; the build isn't affected.
- Something far down the page plays when the page loads, so you may not see it. In a project with Motion, choose **In view**.
- A component that is used in several places can't be animated in only one of them. Syzygy says how many places a save changes.
- The page may play the animation again whenever your code puts the element on the page again. That is how entrances work.
- With Motion, the code for hover and press reads a ref while it draws, which strict React lint rules may point out.
- Inputs, pictures, things that cut off what sticks out (`overflow: hidden`), and things that use both their `::before` and `::after` can’t hold their place. They get only a small hover or press.
- Links and buttons inside something that moves on hover move along with it. Syzygy says so when it is more than 3 px, and offers a smaller one.
- Where two things touch and their border falls between two pixels of the screen, that one pixel can belong to either of them.
- Holding the place needs Chrome or Edge 105, Safari 16.4 or Firefox 128, or newer. In older ones the clickable place moves along.
- A hover in CSS that comes back by itself, such as a wobble, stops at once when the mouse leaves.
- In Safari, something that is centered with a shift (`translate`) and has a CSS transition on it can start a little off its place, if its styles load after it appears. Other browsers get it right.
- Tested on macOS, with Chromium, Firefox and WebKit, React 18 and 19, Vite 7 and 8, and Motion 12 to 15. Not tested: Windows, Linux, phones and tablets, and monorepos.

## Remove
1. In your project's folder:
   ```
   npx --no-install syzygy-motion uninstall
   ```
   It shows the change to your Vite config and asks first. It takes out only the two parts that `init` added: the line that imports `syzygy-motion`, and `syzygy()` in `plugins`.
2. `npm uninstall syzygy-motion`, or the same with your package manager. The first step tells you which.

The animations you saved stay in your code, and keep working.
