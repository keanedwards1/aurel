import sys, numpy as np
# Run from assets/img:  python3 ../../scripts/grade-matte.py   (writes *-matte.jpg, originals untouched)
from PIL import Image, ImageFilter
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vase_fix import fix as vase_fix
rng = np.random.default_rng(7)
ASH = np.array([0.571, 0.517, 0.444]); ASH = ASH / ASH[1]

def lum(a): return a @ np.array([.299, .587, .114])

def grade(src, dst, warm_fix, sat_target=0.31, falloff_side='left', vase=None):
    im = Image.open(src).convert('RGB')
    a = np.asarray(im).astype(np.float32) / 255
    h, w, _ = a.shape

    # 1. soften the crisp AI micro-contrast a touch
    soft = np.asarray(im.filter(ImageFilter.GaussianBlur(1.6))).astype(np.float32) / 255
    a = a * 0.8 + soft * 0.2

    # 2. flatten the "spotlit" large-scale glow: pull bright local regions down
    L = lum(a)
    base = np.asarray(Image.fromarray((L * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(w * 0.05))).astype(np.float32) / 255
    glow = np.clip(base - np.median(base), 0, None)
    a = a * (1 - 0.6 * glow)[..., None]
    L0 = lum(np.asarray(im).astype(np.float32) / 255).mean()

    # 3. white balance part-way toward the Ash photo's neutral
    m = a.reshape(-1, 3).mean(0); m = m / m[1]
    a = a * (1 + warm_fix * (ASH / m - 1))

    # 4. matte tone curve: lifted blacks, rolled-off highlights (1.0 -> ~0.9)
    x = np.clip(a, 0, 1)
    knee = 0.68
    hi = knee + (1 - knee) * 0.7 * np.tanh((x - knee) / ((1 - knee) * 0.7))
    x = np.where(x > knee, hi, x)
    x = 0.04 + x * 0.94

    # 5. desaturate toward the target mean saturation
    hsv_s = np.asarray(Image.fromarray((np.clip(x,0,1) * 255).astype(np.uint8)).convert('HSV'))[..., 1].mean() / 255
    k = min(1.0, sat_target / hsv_s)
    Lx = lum(x)[..., None]
    x = Lx + (x - Lx) * k

    # 6. natural window fall-off + soft vignette
    xs = np.linspace(0, 1, w)[None, :]; ys = np.linspace(0, 1, h)[:, None]
    side = xs if falloff_side == 'left' else 1 - xs
    fall = 1 - 0.2 * side ** 1.3 - 0.08 * ys ** 2
    vig = 1 - 0.14 * (((xs - .5) * 2) ** 2 + ((ys - .5) * 2) ** 2) ** 1.5 / 2.8
    x = x * (fall * vig)[..., None]

    # 6b. restore overall exposure (compress range, don't just darken)
    x = x * min(1.12, (L0 * 0.97) / lum(x).mean())
    # 6c. cool, slightly green daylight in the shadows; keep highlights warm-neutral
    Ls = lum(np.clip(x, 0, 1))[..., None]
    sh = (1 - Ls) ** 2
    x = x + sh * np.array([-0.018, 0.0, 0.012])

    # 6d. per-vase realism pass on the graded room (mask cut from the original)
    if vase:
        x = vase_fix(np.clip(x, 0, 1).astype(np.float32), mask_src=np.asarray(im), **vase)

    # 7. fine luminance grain
    x = x + rng.normal(0, 0.011, (h, w, 1)).astype(np.float32)

    out = Image.fromarray((np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8))
    out.save(dst, quality=86, optimize=True, progressive=True)

grade('home-bone.jpg',  'home-bone-matte.jpg',  0.35, 0.31, 'left',
      vase=dict(box=(0.505, 0.545, 0.815, 0.855), glaze_hex='#E8D9C0', expo=0.94, side=0.3, color=1.0, light=0.0, gloss=0.04, mottle=0.03, seed=1))
grade('home-tide.jpg',  'home-tide-matte.jpg',  0.8, 0.30, 'left',
      vase=dict(box=(0.325, 0.49, 0.685, 0.845), glaze_hex='#3D5955', expo=0.92, side=0.36, color=1.0, light=0.85, gloss=0.07, mottle=0.06, seed=2))
grade('home-ember.jpg', 'home-ember-matte.jpg', 0.9, 0.30, 'left',
      vase=dict(box=(0.42, 0.55, 0.725, 0.85), glaze_hex='#A9583A', expo=0.95, side=0.34, color=0.5, light=0.3, gloss=0.0, mottle=0.045, seed=3))
