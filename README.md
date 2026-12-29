# tracker-app

A notebook-style monthly habit tracker. Open `index.html` in a browser — no build step.

- Tap a square to tick a habit off for that day.
- `+` adds a habit; tap a habit name to rename, retype or delete it.
- Habits are colour-coded: black = do every day, red = avoid, blue = not daily but counted over the month.
- The bottom row totals each habit for the month.
- Pull or tap the red **Graphs** ribbon for daily values such as sleep. Slide along a day's row to plot it, or type the number; `+ graph` adds another.
- Swipe sideways to turn to another month.

Data is saved in the browser (`localStorage`).

## Using it on an iPhone

The app is installable as a home-screen app (it runs full screen and works offline once opened).

1. Host this folder over HTTPS, e.g. GitHub Pages: repo **Settings → Pages → Deploy from a branch**, pick the branch and `/ (root)`.
2. Open the page URL in Safari on the iPhone.
3. Tap **Share → Add to Home Screen**.

## Look and feel

A month always fits one screen: `app.js` sizes the rows from the screen height. The aged paper is a single
pre-rendered image (`paper.webp`). Lines are sketched with [Rough.js](https://github.com/rough-stuff/rough),
motion uses [GSAP](https://gsap.com), and the lettering is Patrick Hand; all are vendored in `vendor/`.
