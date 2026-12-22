"""A437 — a photo of a signature → only its ink (pdf_generators/dtr_sign_image.py). All the signatures are made up."""
import base64
import io
import math
import os
import random
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, ROOT)

from PIL import Image, ImageDraw, ImageFilter  # noqa: E402
from pdf_generators.dtr_sign_image import INK, MAX_PNG, SignatureError, check_signature_png, clean_signature  # noqa: E402

FAIL = N = 0
random.seed(7)


def ok(label, cond, extra=None):
    global FAIL, N
    N += 1
    print(("  ok   " if cond else "  FAIL ") + label + ("" if cond or extra is None else "\n     " + str(extra)[:400]))
    FAIL += 0 if cond else 1


def scribble(size, box, ink=(20, 24, 40), paper=(248, 247, 244), width=9):
    """A looping made-up signature inside box (x0, y0, x1, y1)."""
    im = Image.new("RGB", size, paper)
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = box
    pts = [(x0 + (x1 - x0) * t / 300 + 26 * math.sin(t / 7), (y0 + y1) / 2 + (y1 - y0) / 2 * math.sin(t / 11) * math.cos(t / 47)) for t in range(301)]
    d.line(pts, fill=ink, width=width, joint="curve")
    d.line([(x0, y1), (x1, y1 - 18)], fill=ink, width=max(2, width - 3))
    return im


def raw(im, fmt="PNG", **kw):
    b = io.BytesIO()
    im.save(b, fmt, **kw)
    return b.getvalue()


def look(png):
    im = Image.open(io.BytesIO(png))
    a = im.convert("RGBA").getchannel("A")
    solid = a.point(lambda v: 255 if v > 127 else 0)
    n = sum(solid.histogram()[128:])
    return im, a, solid.getbbox(), n / (im.width * im.height)


def good(label, data):
    try:
        png = clean_signature(data)
    except SignatureError as e:
        ok(label, False, str(e))
        return None
    im, a, box, cover = look(png)
    ok(label + ": %d × %d, %.1f KB, %.0f %% ink" % (im.width, im.height, len(png) / 1024, cover * 100),
       im.width <= 600 and im.height <= 240 and len(png) <= MAX_PNG and 0.02 < cover < 0.55
       and box[0] < 22 and box[1] < 22 and im.width - box[2] < 22 and im.height - box[3] < 22, (box, im.size))
    corners = [a.getpixel(p) for p in ((0, 0), (im.width - 1, 0))]
    ok("  the paper is gone", max(corners) < 40, corners)
    return png


def refused(label, data, words):
    try:
        clean_signature(data)
        ok(label, False, "accepted")
    except SignatureError as e:
        ok(label + ": " + str(e), words in str(e), str(e))


print("\n== 1 · pictures people will send ==")
plain = scribble((1200, 800), (300, 300, 900, 500))
png1 = good("a dark pen on white paper", raw(plain))
good("a blue ballpoint, thin", raw(scribble((1600, 1000), (400, 380, 1200, 620), ink=(52, 78, 168), width=4)))
grain = plain.copy()
shade = Image.linear_gradient("L").resize(plain.size).rotate(180).point(lambda v: 110 + v * 145 // 255)
grain = Image.composite(grain, Image.new("RGB", plain.size, (30, 30, 34)), shade)
good("a shadow across the page", raw(grain, "JPEG", quality=80))
phone = scribble((4032, 3024), (1100, 1200, 2900, 1800), width=22, paper=(214, 209, 198)).filter(ImageFilter.GaussianBlur(1.5))
px = phone.load()
for _ in range(60000):
    x, y = random.randrange(4032), random.randrange(3024)
    px[x, y] = tuple(max(0, min(255, c + random.randint(-30, 30))) for c in px[x, y])
good("a full-size phone photo with grain", raw(phone, "JPEG", quality=85))
table = Image.new("RGB", (1600, 1200), (74, 52, 38))
table.paste(scribble((1150, 900), (250, 350, 900, 560)), (260, 160))
t = good("the paper on a dark table: only the signature", raw(table, "JPEG", quality=88))
if t:
    ratio = Image.open(io.BytesIO(t)).size
    ok("  the table's edge is not part of it", 2.2 < ratio[0] / ratio[1] < 4.5, ratio)
one_side = Image.new("RGB", (1600, 1000), (60, 60, 66))
one_side.paste(scribble((1300, 1000), (250, 400, 1000, 640)), (0, 0))
t = good("a dark strip down one side", raw(one_side, "JPEG", quality=88))
ok("  the strip is not part of it", t and 2.4 < Image.open(io.BytesIO(t)).size[0] / Image.open(io.BytesIO(t)).size[1] < 4.5)
good("a thick marker, cut close", raw(scribble((700, 260), (30, 30, 670, 230), width=20)))
clear = Image.new("RGBA", (900, 400), (0, 0, 0, 0))
s = scribble((900, 400), (120, 120, 780, 280), paper=(255, 255, 255)).convert("L")
clear.putalpha(s.point(lambda v: 255 - v))
good("a transparent PNG", raw(clear))
good("cut close, touching the edges", raw(scribble((640, 210), (4, 6, 632, 204))))
ex = Image.Exif()
ex[0x0112] = 6
side = good("a phone photo saved on its side (EXIF)", raw(plain.rotate(90, expand=True), "JPEG", quality=90, exif=ex))
if side:
    w, h = Image.open(io.BytesIO(side)).size
    ok("  comes out upright", w > h * 1.8, (w, h))

print("\n== 2 · pictures that are not a signature ==")
refused("a blank page", raw(Image.new("RGB", (1200, 800), (250, 249, 246))), "could not find")
refused("a blank page with a shadow", raw(Image.composite(Image.new("RGB", plain.size, (250, 250, 248)), Image.new("RGB", plain.size, (30, 30, 34)), shade), "JPEG"), "could not find")
refused("a dark photo", raw(Image.new("RGB", (1200, 800), (22, 20, 25))), "could not find")
dot = Image.new("RGB", (1200, 800), (250, 250, 250))
ImageDraw.Draw(dot).ellipse([600, 400, 625, 425], fill=(0, 0, 0))
refused("a dot", raw(dot), "could not find")
stripes = Image.new("RGB", (1200, 800), (250, 250, 250))
for y in range(100, 700, 40):
    ImageDraw.Draw(stripes).rectangle([100, y, 1100, y + 24], fill=(10, 10, 10))
refused("a page full of black bars", raw(stripes), "too dark")
refused("a text file", b"hello, not a picture", "not a picture")
refused("a PDF", b"%PDF-1.4 nothing", "not a picture")
refused("a tiny picture", raw(Image.new("RGB", (20, 20))), "too small")

print("\n== 3 · what the browser sends back is checked and made again ==")
again = check_signature_png(png1)
ok("a cleaned picture passes and comes out the same", again == png1, (len(again), len(png1)))
ok("it fits one sheet cell", len(base64.b64encode(png1)) < 45000)
colours = {c[1][:3] for c in Image.open(io.BytesIO(again)).convert("RGBA").getcolors(100000)}
ok("one ink colour, whatever was sent", colours == {INK}, colours)
red = Image.open(io.BytesIO(png1)).convert("RGBA")
red = Image.merge("RGBA", (Image.new("L", red.size, 255), Image.new("L", red.size, 0), Image.new("L", red.size, 0), red.getchannel("A")))
from PIL.PngImagePlugin import PngInfo  # noqa: E402
info = PngInfo()
info.add_text("note", "<script>hidden</script>")
back = check_signature_png(raw(red, pnginfo=info))
ok("a recoloured one with hidden text: only the shape is kept", b"script" not in back and {c[1][:3] for c in Image.open(io.BytesIO(back)).convert("RGBA").getcolors(100000)} == {INK})
for label, data in (("a photo", raw(plain, "JPEG")), ("a solid block", raw(Image.new("RGBA", (400, 200), (0, 0, 0, 255)))),
                    ("an empty picture", raw(Image.new("RGBA", (400, 200), (0, 0, 0, 0)))), ("one that is too big", raw(Image.new("RGBA", (900, 200), (0, 0, 0, 0)))),
                    ("nothing", b"")):
    try:
        check_signature_png(data)
        ok(label + " is refused", False)
    except SignatureError:
        ok(label + " is refused", True)

if os.environ.get("SHOW"):
    open(os.environ["SHOW"], "wb").write(clean_signature(raw(phone, "JPEG", quality=85)))
print("\n%s" % ("all %d passed" % N if not FAIL else "%d of %d FAILED" % (FAIL, N)))
sys.exit(1 if FAIL else 0)
