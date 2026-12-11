"""Draw the FamilyTree app icon: a horizontal tree branching from one person (1 -> 2 -> 4).

Regenerate from the app folder with:  python assets/make_icon.py assets assets
(the second argument is where a small preview.png sheet goes)"""
from PIL import Image, ImageDraw

out_dir = sys.argv[1]
S = 1024 * 4  # supersample, then shrink for smooth edges
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
u = S / 1024  # design units -> pixels

def U(*v):
    return [x * u for x in v]

# Background: rounded square in the app's accent blue, with a slightly lighter top
pad, rad = 40, 200
d.rounded_rectangle(U(pad, pad, 1024 - pad, 1024 - pad), radius=rad * u, fill=(47, 93, 138, 255))
grad = Image.new('RGBA', (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(grad)
for y in range(int(pad * u), int(520 * u)):
    a = int(40 * (1 - (y - pad * u) / (480 * u)))
    gd.line([(0, y), (S, y)], fill=(255, 255, 255, max(a, 0)))
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle(U(pad, pad, 1024 - pad, 1024 - pad), radius=rad * u, fill=255)
img.paste(Image.alpha_composite(img, grad), (0, 0), mask)
d = ImageDraw.Draw(img)

line = (236, 230, 218, 255)
lw = 34 * u

# Node positions (x, y) in design units
root = (230, 512)
kids = [(512, 322), (512, 702)]
grand = [(790, 222), (790, 422), (790, 602), (790, 802)]

def elbow(a, b):
    """Smooth S-curve from a to b, leaving and arriving horizontally."""
    (x1, y1), (x2, y2) = a, b
    mx = (x1 + x2) / 2
    n = 400
    r = lw / 2
    for i in range(n + 1):
        t = i / n
        x = (1-t)**3*x1 + 3*(1-t)**2*t*mx + 3*(1-t)*t**2*mx + t**3*x2
        y = (1-t)**3*y1 + 3*(1-t)**2*t*y1 + 3*(1-t)*t**2*y2 + t**3*y2
        d.ellipse((x*u - r, y*u - r, x*u + r, y*u + r), fill=line)

for k in kids:
    elbow(root, k)
elbow(kids[0], grand[0]); elbow(kids[0], grand[1])
elbow(kids[1], grand[2]); elbow(kids[1], grand[3])

def node(c, r, fill, ring=(255, 255, 255, 255), ring_w=0):
    x, y = c
    if ring_w:
        d.ellipse(U(x - r - ring_w, y - r - ring_w, x + r + ring_w, y + r + ring_w), fill=ring)
    d.ellipse(U(x - r, y - r, x + r, y + r), fill=fill)

cream = (250, 246, 238, 255)
gold = (232, 178, 74, 255)
male = (138, 180, 226, 255)
female = (232, 160, 192, 255)

node(root, 105, gold, ring=cream, ring_w=26)  # the starting individual
for k in kids:
    node(k, 78, cream)
for i, g in enumerate(grand):
    node(g, 62, male if i % 2 == 0 else female, ring=cream, ring_w=18)

big = img
os.makedirs(out_dir, exist_ok=True)
png = big.resize((512, 512), Image.LANCZOS)
png.save(os.path.join(out_dir, 'icon.png'))
big.resize((256, 256), Image.LANCZOS).save(
    os.path.join(out_dir, 'icon.ico'),
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
# Preview sheet at small sizes
sheet = Image.new('RGBA', (16 + 32 + 48 + 256 + 60, 270), (240, 240, 240, 255))
x = 10
for s in (16, 32, 48, 256):
    sheet.paste(big.resize((s, s), Image.LANCZOS), (x, 5), big.resize((s, s), Image.LANCZOS))
    x += s + 15
sheet.save(os.path.join(sys.argv[2], 'preview.png'))
print('ok')
