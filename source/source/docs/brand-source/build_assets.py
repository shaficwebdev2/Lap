"""Builds Lap brand assets from the three supplied images.

usage: python3 -I build_assets.py <project_root> <emblem.jpg> <app_icon.jpg> <logo.jpg>
Outputs (under <project_root>/public): brand/lap-emblem.webp, brand/lap-logo.webp,
icons/icon-192.png, icons/icon-512.png, icons/icon-maskable-512.png,
icons/apple-touch-icon.png, icons/favicon-32.png, favicon.ico
"""
import sys, os
import numpy as np
import cv2
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

root, emblem_p, icon_p, logo_p = sys.argv[1:5]
pub = os.path.join(root, 'public')
os.makedirs(os.path.join(pub, 'brand'), exist_ok=True)
os.makedirs(os.path.join(pub, 'icons'), exist_ok=True)


def save_webp(img, path, quality=90):
    img.save(path, 'WEBP', quality=quality, alpha_quality=100, method=6)


# ---------------------------------------------------------------- A. emblem
emb = np.asarray(Image.open(emblem_p).convert('RGB'))
R, G, B = (emb[..., i].astype(int) for i in range(3))
gold = ((R > 90) & (R > B * 1.25) & (R > G * 0.9)).astype(np.uint8)
gold = cv2.morphologyEx(gold, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
n, lab, stats, _ = cv2.connectedComponentsWithStats(gold, connectivity=8)
keep = np.zeros_like(gold)
for i in range(1, n):
    if stats[i, cv2.CC_STAT_AREA] >= 300:
        keep[lab == i] = 1
pts = cv2.findNonZero(keep)
hull = cv2.convexHull(pts)
SS = 4
h, w = gold.shape
big = np.zeros((h * SS, w * SS), np.uint8)
cv2.fillConvexPoly(big, (hull.reshape(-1, 2) * SS).astype(np.int32), 255)
big = cv2.erode(big, np.ones((3, 3), np.uint8), iterations=2 * SS)  # cut ~2px fringe
alpha = cv2.resize(big, (w, h), interpolation=cv2.INTER_AREA)
x, y, bw, bh = cv2.boundingRect(hull)
print('emblem hull bbox', x, y, bw, bh)
rgba = np.dstack([emb, alpha])
side = max(bw, bh) + 8
cx, cy = x + bw / 2, y + bh / 2
x0, y0 = int(round(cx - side / 2)), int(round(cy - side / 2))
emb_img = Image.fromarray(rgba, 'RGBA').crop((x0, y0, x0 + side, y0 + side))
emblem_full = emb_img  # keep full-res for favicons
emblem_384 = emb_img.resize((256, 256), Image.LANCZOS)
save_webp(emblem_384, os.path.join(pub, 'brand', 'lap-emblem.webp'), 88)

# ------------------------------------------------------------------ B. logo
lg8 = np.asarray(Image.open(logo_p).convert('RGB'))
lg = lg8.astype(np.float32)
mn, mx = lg.min(axis=2), lg.max(axis=2)
bgish = ((mn >= 236) & ((mx - mn) <= 10)).astype(np.uint8)
n, lab, stats, _ = cv2.connectedComponentsWithStats(bgish, connectivity=4)
H, W = bgish.shape
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
trans = np.isin(lab, list(border))
pockets = 0
for i in range(1, n):
    if i in border:
        continue
    area = stats[i, cv2.CC_STAT_AREA]
    top, height = stats[i, cv2.CC_STAT_TOP], stats[i, cv2.CC_STAT_HEIGHT]
    if area >= 1500 and top + height < 1130:   # background pockets inside the emblem only
        trans |= lab == i
        pockets += 1
print('logo exterior labels', len(border), 'pockets keyed', pockets)

band = ndi.binary_dilation(trans, iterations=3) & ~trans
interior = ~(trans | band)
_, idx = ndi.distance_transform_edt(~interior, return_indices=True)
subject = lg[idx[0], idx[1]]            # nearest solid subject colour for every pixel
white = np.array([255, 255, 255], np.float32)
d = subject - white
dd = (d * d).sum(axis=2)
proj = ((lg - white) * d).sum(axis=2) / np.maximum(dd, 1)
a = np.clip(proj, 0, 1)
a = np.where(dd < 900, 1.0, a)           # subject colour ~white: alpha is unreliable, keep opaque
alpha_l = np.where(trans, 0.0, np.where(band, a, 1.0))
color = np.where(band[..., None], subject, lg)
color = np.where(trans[..., None], subject, color)  # avoid dark fringes when resizing
rgba_l = np.dstack([np.clip(color, 0, 255), alpha_l * 255]).astype(np.uint8)
ys, xs = np.where(alpha_l > 0.03)
lx0, lx1, ly0, ly1 = xs.min() - 6, xs.max() + 6, ys.min() - 6, ys.max() + 6
print('logo bbox', lx0, lx1, ly0, ly1)
logo_img = Image.fromarray(rgba_l, 'RGBA').crop((lx0, ly0, lx1, ly1))
tw = 480
th = round(logo_img.height * tw / logo_img.width)
logo_img = logo_img.resize((tw, th), Image.LANCZOS)
save_webp(logo_img, os.path.join(pub, 'brand', 'lap-logo.webp'), 84)
print('logo size', logo_img.size)

# ------------------------------------------------------------- C. app icon
ic = np.asarray(Image.open(icon_p).convert('RGB')).astype(np.float32)
S = 1600
DX, DY = 10, 45                                        # shift source -> canvas (content centred)

# tile region of the source (rounded rect), shrunk to avoid bevel + white corners
tile = ndi.binary_fill_holes(ic.min(axis=2) < 215)
dist = ndi.distance_transform_edt(tile)
wgt = np.clip((dist - 75) / 60.0, 0, 1).astype(np.float32)     # 0 at bevel/corners, 1 deep inside


def med(y0, y1, x0, x1):
    return np.median(ic[y0:y1, x0:x1].reshape(-1, 3), axis=0)


TOP, BOT = med(80, 125, 700, 900), med(1410, 1480, 500, 1100)
rows = np.arange(330, 1301)
sL = ndi.gaussian_filter1d(np.median(ic[330:1301, 190:215], axis=1), 12, axis=0)
sR = ndi.gaussian_filter1d(np.median(ic[330:1301, 1385:1410], axis=1), 12, axis=0)
xp = np.concatenate([[100], rows, [1450]])
ys_src = np.arange(S) - DY                                       # source row for each canvas row
profL = np.stack([np.interp(ys_src, xp, np.concatenate([[TOP[c]], sL[:, c], [BOT[c]]])) for c in range(3)], axis=1)
profR = np.stack([np.interp(ys_src, xp, np.concatenate([[TOP[c]], sR[:, c], [BOT[c]]])) for c in range(3)], axis=1)
xs_src = np.arange(S) - DX
t = np.clip((xs_src - 202) / (1397 - 202), 0, 1)
bgm = profL[:, None, :] * (1 - t[None, :, None]) + profR[:, None, :] * t[None, :, None]   # S x S x 3

src_shift = np.zeros_like(bgm); w_shift = np.zeros((S, S), np.float32)
src_shift[DY:, DX:] = ic[:S - DY, :S - DX]
w_shift[DY:, DX:] = wgt[:S - DY, :S - DX]
canvas = bgm + w_shift[..., None] * (src_shift - bgm)
full = np.clip(canvas, 0, 255).astype(np.uint8)        # full-bleed square, content at source scale

# gold content (ring + LAP lettering) -> minimal enclosing circle for the maskable safe zone
R2, G2, B2 = (ic[..., i] for i in range(3))
g = ((R2 > 90) & (R2 > B2 * 1.25) & (R2 > G2 * 0.9) & (wgt > 0.5)).astype(np.uint8)
g = cv2.morphologyEx(g, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
n2, lab2, st2, _ = cv2.connectedComponentsWithStats(g, connectivity=8)
for i in range(1, n2):
    if st2[i, cv2.CC_STAT_AREA] < 300:
        g[lab2 == i] = 0
hp = cv2.convexHull(cv2.findNonZero(g)).astype(np.float32)
(ccx, ccy), cr = cv2.minEnclosingCircle(hp)
ccx += DX; ccy += DY
print('icon content circle', round(ccx), round(ccy), round(cr))


def save_png(img, path):
    if img.mode == 'RGBA':
        q = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    else:
        q = img.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
    q.save(path, optimize=True)


# --- "any" icon: rounded tile, transparent corners
rad = int(0.2 * S)
m = Image.new('L', (S * 2, S * 2), 0)
ImageDraw.Draw(m).rounded_rectangle((0, 0, S * 2 - 1, S * 2 - 1), radius=rad * 2, fill=255)
m = m.resize((S, S), Image.LANCZOS)
any_img = Image.fromarray(full, 'RGB').convert('RGBA')
any_img.putalpha(m)
save_png(any_img.resize((512, 512), Image.LANCZOS), os.path.join(pub, 'icons', 'icon-512.png'))
save_png(any_img.resize((192, 192), Image.LANCZOS), os.path.join(pub, 'icons', 'icon-192.png'))

# --- maskable: content shrunk into the central 80% circle, full-bleed background
s = (0.40 * S * 0.96) / cr
sz = int(round(S * s))
small = cv2.resize(full, (sz, sz), interpolation=cv2.INTER_AREA)
px, py = ccx * s, ccy * s
left = int(round(S / 2 - px)); top = int(round(S / 2 - py))
big_m = cv2.copyMakeBorder(small, max(top, 0), max(S - top - sz, 0), max(left, 0), max(S - left - sz, 0), cv2.BORDER_REPLICATE)
big_m = big_m[max(-top, 0):max(-top, 0) + S, max(-left, 0):max(-left, 0) + S]
assert big_m.shape[:2] == (S, S), big_m.shape
mask_img = Image.fromarray(big_m, 'RGB')
save_png(mask_img.resize((512, 512), Image.LANCZOS), os.path.join(pub, 'icons', 'icon-maskable-512.png'))

# --- apple touch icon: opaque full-bleed (iOS rounds the corners itself)
save_png(Image.fromarray(full, 'RGB').resize((180, 180), Image.LANCZOS), os.path.join(pub, 'icons', 'apple-touch-icon.png'))

# --- favicons from the emblem (the full lockup is unreadable at 16-48px)
em256 = emblem_full.resize((256, 256), Image.LANCZOS)
em256.resize((32, 32), Image.LANCZOS).save(os.path.join(pub, 'icons', 'favicon-32.png'), optimize=True)
em256.save(os.path.join(pub, 'favicon.ico'), format='ICO', sizes=[(16, 16), (32, 32), (48, 48)])

# --- contact sheet for visual QA
sheet = Image.new('RGB', (1500, 640), (200, 40, 160))
def paste(img, xy, size):
    im = img.resize(size, Image.LANCZOS).convert('RGBA'); sheet.paste(im, xy, im)
paste(any_img, (10, 10), (256, 256))
paste(mask_img, (280, 10), (256, 256))
circ = Image.new('L', (256, 256), 0); ImageDraw.Draw(circ).ellipse((0, 0, 255, 255), fill=255)
mm = mask_img.resize((256, 256), Image.LANCZOS).convert('RGBA'); mm.putalpha(circ); sheet.paste(mm, (550, 10), mm)
paste(Image.fromarray(full, 'RGB'), (820, 10), (180, 180))
bg1 = Image.new('RGB', (420, 340), (245, 248, 252)); sheet.paste(bg1, (10, 270))
paste(logo_img, (20, 275), (int(logo_img.width * 320 / logo_img.height), 320))
bg2 = Image.new('RGB', (300, 300), (16, 43, 85)); sheet.paste(bg2, (450, 270))
paste(emblem_384, (470, 280), (200, 200)); paste(emblem_384, (690, 290), (40, 40)); paste(emblem_384, (690, 340), (32, 32))
bg3 = Image.new('RGB', (300, 300), (255, 255, 255)); sheet.paste(bg3, (770, 270))
paste(emblem_384, (790, 280), (120, 120)); paste(logo_img, (930, 280), (int(logo_img.width * 120 / logo_img.height), 120))
sheet.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'contact_sheet.png'))
print('done')
