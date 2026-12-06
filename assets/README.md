# Home screen artwork

The title screen loads these two files directly. Replace either one and
hard-refresh (`Ctrl+Shift+R`) — no code change is needed.

| File | Used for | Notes |
| --- | --- | --- |
| `logo.png` | The emblem above the wordmark | Transparent PNG, currently 96 × 80. It is drawn at up to 132 px tall, so keep it crisp; the title text itself is set in CSS type beneath it. |
| `screenshot.png` | The picture in the **What's New** card | Currently 365 × 271 (about 4:3). The card is sized to this exact ratio, so keep future images at the same proportions. The card's frame uses the same ratio as this image (`aspect-ratio: 365 / 271` in `css/style.css`) and the image fills it with `object-fit: cover`, so keep the interesting part centred. |

If either file is missing, its slot falls back to a built-in placeholder (the
wordmark alone for the logo, a labelled panel for the screenshot) instead of a
broken-image icon.

To use a different filename or format, change the matching `src` in
`index.html` (`#home-logo` or `#home-shot`).

## Cropping rule

New photos for the What's New card are cropped to the card's ratio, 365 : 271
(the same ratio as 404 : 300). Crop to that ratio first, and ask which part of
the picture must stay in frame before cropping.
