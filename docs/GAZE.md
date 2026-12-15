# Gaze tracking and heatmap (Phase IV, Person A)

Status: **step 1 of 4 done** (heatmap tool). Gaze estimate, in-app heatmap layer and the two adaptive rules are not built yet.

## Privacy
Gaze points show what a person looked at. They are never committed (`/gaze/`, `tools/gaze/out/`, `tools/gaze/*.csv` are ignored) and only exported by the facilitator on purpose.

## Heatmap tool (`tools/gaze/heatmap.py`)
Points (x, y in screen pixels) -> counted per pixel -> Gaussian blur (`--sigma`, default 25 px) -> scaled to 0..1 -> colour overlay (blue, green, yellow, red) on a screenshot. Points outside the screen are dropped, not clipped to the border. Empty areas stay transparent.

    python tools/gaze/heatmap.py --csv data-6.csv --bg bg-image.png --out out.png
    cd tools/gaze && python -m pytest -q

Reproduces the Lab 7 example (`data-6.csv`, 48,993 points, on the 1440x900 `bg-image.png`): the hot area is the lower right, as in the lab. Verified here by running it and looking at the picture; the unit tests check the peak sits on the densest point.

## Still to build
1. Gaze estimate from the camera (calibration, measured error).
2. In-app heatmap layer at `/?gaze=1`, per screen.
3. Two adaptive rules (off by default, toggles in screen 14).
4. Skeleton actions with $P.
