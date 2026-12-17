"""Per-vase realism pass for the gallery photos (runs before grade-matte's global grade).
Cuts the vase out with GrabCut, then adds window-side form shading, pulls the glaze toward
the site's swatch colour with soft mottling, softens the cut-out edge, and drops a contact shadow."""
import cv2, numpy as np

def _hex_lab(h):
    rgb = np.array([[[int(h[i:i+2], 16) / 255 for i in (1, 3, 5)]]], np.float32)
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB)[0, 0]

def vase_mask(rgb, box):
    h, w = rgb.shape[:2]; x0, y0, x1, y1 = box; sc = 0.5
    sm = cv2.resize(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), None, fx=sc, fy=sc)
    rect = (int(x0*w*sc), int(y0*h*sc), int((x1-x0)*w*sc), int((y1-y0)*h*sc))
    m = np.zeros(sm.shape[:2], np.uint8); cv2.setRNGSeed(1)
    cv2.grabCut(sm, m, rect, np.zeros((1, 65)), np.zeros((1, 65)), 6, cv2.GC_INIT_WITH_RECT)
    mk = ((m == 1) | (m == 3)).astype(np.uint8)
    _, lab, st, _ = cv2.connectedComponentsWithStats(mk)
    mk = (lab == 1 + np.argmax(st[1:, cv2.CC_STAT_AREA])).astype(np.uint8)
    for r in range(mk.shape[0]):                       # vases are convex row by row
        xs = np.flatnonzero(mk[r])
        if xs.size: mk[r, xs[0]:xs[-1] + 1] = 1
    mk = cv2.morphologyEx(mk, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    return cv2.resize(mk.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)

def fix(a, box, glaze_hex, expo=0.9, side=0.34, color=0.7, light=0.5, gloss=0.0, mottle=0.05, seed=0, mask_src=None):
    """a: float32 RGB 0..1. mask_src: uint8 RGB to segment from (defaults to a). Returns corrected copy."""
    h, w = a.shape[:2]
    m = vase_mask(mask_src if mask_src is not None else (a * 255).astype(np.uint8), box)
    ys, xs = np.nonzero(m > 0.5)
    top, bot = ys.min(), ys.max()
    # per-pixel position across (u) and down (v) the vase
    left = np.full(h, w, np.float32); right = np.zeros(h, np.float32)
    np.minimum.at(left, ys, xs.astype(np.float32)); np.maximum.at(right, ys, xs.astype(np.float32))
    X = np.arange(w, dtype=np.float32)[None, :]
    u = np.clip((X - left[:, None]) / np.maximum(right - left, 1)[:, None], 0, 1)
    v = np.clip((np.arange(h, dtype=np.float32)[:, None] - top) / max(bot - top, 1), 0, 1) * np.ones((1, w), np.float32)
    ss = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))

    # 1. form shading: lit from the window (left), terminator on the right, belly turning under
    shade = 1 - side * ss(0.3, 1.0, u) ** 1.2 - 0.1 * (1 - ss(0.0, 0.14, u)) - 0.14 * ss(0.55, 1.0, v)
    shade = cv2.GaussianBlur(shade.astype(np.float32), (0, 0), 6)
    rng = np.random.default_rng(seed)
    n = cv2.GaussianBlur(rng.standard_normal((h, w)).astype(np.float32), (0, 0), w * 0.012)
    n = n / (n.std() + 1e-6)
    shade = shade * (1 + mottle * n)

    # 2. glaze colour toward the swatch (in Lab), then exposure + shading
    lab = cv2.cvtColor(a.astype(np.float32), cv2.COLOR_RGB2LAB)
    T = _hex_lab(glaze_hex); sel = m > 0.5
    mean = lab[sel].mean(0)
    lab2 = lab.copy()
    lab2[..., 1] += color * (T[1] - mean[1]); lab2[..., 2] += color * (T[2] - mean[2])
    lab2[..., 0] += light * (T[0] - mean[0])
    v_rgb = np.clip(cv2.cvtColor(lab2, cv2.COLOR_LAB2RGB), 0, 1) * expo * shade[..., None]

    # 3. soft window reflection on glossier glazes
    if gloss:
        streak = np.exp(-((u - 0.2) / 0.06) ** 2) * ss(0.05, 0.25, v) * (1 - ss(0.45, 0.75, v))
        streak = cv2.GaussianBlur(streak.astype(np.float32), (0, 0), 10)
        v_rgb = v_rgb + gloss * streak[..., None] * np.array([0.95, 0.97, 1.0], np.float32)

    mf = cv2.GaussianBlur(m, (0, 0), 1.6)[..., None]
    out = a * (1 - mf) + v_rgb * mf

    # 4. soften the cut-out edge
    soft = cv2.GaussianBlur(out, (0, 0), 1.8)
    band = cv2.GaussianBlur(m, (0, 0), 3.5); band = np.clip(4 * band * (1 - band), 0, 1)[..., None]
    out = out * (1 - 0.75 * band) + soft * 0.75 * band

    # 5. contact shadow under the foot, pushed away from the window
    x0, y0, x1, y1 = box
    bw = (right[bot] - left[bot]) if right[bot] > left[bot] else (x1 - x0) * w * 0.6
    cx = (left[bot] + right[bot]) / 2 + bw * 0.18; cy = y1 * h - h * 0.004
    Y = np.arange(h, dtype=np.float32)[:, None]
    e = ((X - cx) / (bw * 0.8)) ** 2 + ((Y - cy) / (h * 0.016)) ** 2
    sh = np.exp(-e * 2.2) * ss(cy - h * 0.012, cy + h * 0.002, Y)
    sh = cv2.GaussianBlur(sh.astype(np.float32), (0, 0), 4) * (1 - mf[..., 0])
    out = out * (1 - 0.42 * sh)[..., None]
    return np.clip(out, 0, 1).astype(np.float32)
