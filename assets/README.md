# Home screen artwork

The title screen loads these two files directly. Replace either one and
hard-refresh (`Ctrl+Shift+R`) — no code change is needed.

| File | Used for | Notes |
| --- | --- | --- |
| `logo.png` | The emblem above the wordmark | Transparent PNG, currently 96 × 80. It is drawn at up to 132 px tall, so keep it crisp; the title text itself is set in CSS type beneath it. |
| `screenshot.png` | The picture in the **What's New** card | Currently 241 × 183 (the Warden pedestal artwork); the card was designed for 403 × 317 (4:3), so a larger export will look sharper. The card is a 4:3 frame and the image fills it with `object-fit: cover`, so keep the interesting part centred. |

If either file is missing, its slot falls back to a built-in placeholder (the
wordmark alone for the logo, a labelled panel for the screenshot) instead of a
broken-image icon.

To use a different filename or format, change the matching `src` in
`index.html` (`#home-logo` or `#home-shot`).
