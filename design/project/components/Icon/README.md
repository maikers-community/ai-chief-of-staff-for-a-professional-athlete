One set of solid icons, most of them in two tones of the same colour.

**Two tones**
- The strong tone carries the meaning: the runner, the front person, the cup, the body of the envelope.
- The light tone is the same colour at 35%, for the part that adds depth: the barbell, the second person, the flap.
- Free time, Cancelled and Accounts are a light disc with a strong mark.
- One tone only: Overlap, Suspicious and Place, with the centre cut out so the background shows through and the mark stays clear. Recovery, Open and Close have one tone too.

**Colour**
- An icon takes the colour of the text beside it, and both tones follow: `ink`, `ink-soft`, or `on-accent` on a solid block.
- Only Overlap uses `accent`.
- Never give the two tones different hues.

**Using them**
- 20px everywhere, 24px in the navigation and in notices. Never shrink Open or Close, or their line looks thinner than the rest.
- Use Training when the kind of training is not known.
- Text always stands beside an icon. The exception is a closed day in the board, where opening the day shows the text.

**Same visual size**: the box is 24 for all, the drawing is not. Thin figures are about 22 high, the disc, triangle and shield about 18, wide shapes about 20. Compare a new icon in a list beside Training and Overlap, at 20px, before adding it. The sizes are in `FIT` in `design/icons.py`.

**Drawing a new one**: 24 grid, round corners. Choose one part to be light, and keep the icon readable from the strong part alone. A small mark inside a strong shape is cut out, never light.

**Source**: Training, Strength and Recovery are Apple's SF Symbols `figure.run`, `figure.strengthtraining.traditional` and `figure.cooldown`, licensed for mock-ups and apps on Apple's platforms. The rest is based on Tabler Icons 3.19.0 (MIT); keep `icons/LICENSE` with the files.
