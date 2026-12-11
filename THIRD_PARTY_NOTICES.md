# Third-party notices

This repository contains, or is derived from, the following third-party work. Their licences apply to those parts.

## Chords-Python — Upside Down Labs (MIT)

https://github.com/upsidedownlabs/Chords-Python

- `eeg-iphone/web/js/chords/` (apps, filters, signal logic, page layout) and `eeg-iphone/web/js/board.js`
  (decoding of the Bluetooth packets) are JavaScript ports of the Chords-Python code. The tests in
  `eeg-iphone/test/` compare them with the original Python code.
- `eeg-iphone/web/media/Beetle1.png` … `Beetle10.png` are the Chords beetle images, resized.
- The PC program (`eeg-lab/`) runs on top of an unmodified Chords-Python clone; `install_tiles.py` only adds the
  tile entries and small bridge files, and can remove them.

```
MIT License

Copyright (c) 2024 Upside Down Labs

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Victory sound — Pixabay

`eeg-iphone/web/media/victory.wav` is the sound used by the Chords Tug of War game,
"Brass fanfare with timpani and windchimes (reverberated)", from Pixabay:
https://pixabay.com/sound-effects/brass-fanfare-with-timpani-and-windchimes-reverberated-146260/
It is distributed under the Pixabay Content License (https://pixabay.com/service/license-summary/).

## Font Awesome Free 6.0.0 — Fonticons, Inc.

`eeg-iphone/web/vendor/fontawesome/` — icons: CC BY 4.0; fonts: SIL OFL 1.1; code: MIT.
The full licence text is in `eeg-iphone/web/vendor/fontawesome/LICENSE.txt`. https://fontawesome.com/license/free

## plotly.js (basic) 4.3.1 — Plotly, Inc. (MIT)

`eeg-iphone/web/vendor/plotly-basic.min.js` (used by the CSV Plotter). The licence header is kept in the file.
https://github.com/plotly/plotly.js

## Tailwind CSS 3.4.19 — Tailwind Labs, Inc. (MIT)

`eeg-iphone/web/vendor/chords.css` is compiled with Tailwind CSS from the classes used by the Chords page.
https://github.com/tailwindlabs/tailwindcss

## Algorithms reimplemented from numpy, SciPy and NeuroKit2

`eeg-iphone/web/js/chords/dsp.js` and `eeg-iphone/web/js/eeglab/analysis.js` reimplement in JavaScript the numpy and
SciPy functions used by Chords-Python and by the PC program (lfilter, filtfilt, sosfiltfilt, Welch spectrum, find_peaks,
uniform_filter1d, simpson, detrend, Welch t test, rank correlation) and the "neurokit" R-peak detector of NeuroKit2,
so that the results are identical; the tests compare them with the originals. The filter coefficients in
`eeg-iphone/web/js/chords/coefficients.js` and `eeg-iphone/web/js/eeglab/coefficients.js` were computed with SciPy.

- NumPy — Copyright (c) 2005-2024, NumPy Developers — BSD 3-Clause License — https://numpy.org/doc/stable/license.html
- SciPy — Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers — BSD 3-Clause License —
  https://github.com/scipy/scipy/blob/main/LICENSE.txt
- NeuroKit2 — Copyright (c) 2020 Dominique Makowski — MIT License — https://github.com/neuropsychology/NeuroKit/blob/master/LICENSE
