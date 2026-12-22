"""A437 — a photo of a signature on paper → a small, clean picture of only the ink.

    clean_signature(raw)       bytes of a photo or picture → PNG bytes (transparent, one ink colour, cropped)
    check_signature_png(raw)   the PNG the browser sends back → re-made from its shape alone, or refused

Both raise SignatureError with a sentence for the person. Pillow only (numpy is not in requirements.txt).
Nothing a browser sends is ever stored as it came: the stored PNG is always written here.
"""
import io

from PIL import Image, ImageChops, ImageFilter, ImageOps

INK = (27, 42, 74)            # blue-black, like a pen
MAX_W, MAX_H = 600, 240
MAX_PNG = 30 * 1024           # base64 of this fits one sheet cell
MAX_PIXELS = 40_000_000
_WORK = 1600                  # the longest side the cleaning works on
_FORMATS = ("PNG", "JPEG", "WEBP")
_LEVELS = 15                  # shades of ink kept: 16 colours = a 4-bit PNG


class SignatureError(ValueError):
    """The picture cannot be used; str(e) says why, for the person."""


def _open(raw, formats):
    try:
        im = Image.open(io.BytesIO(raw), formats=formats)
        if im.width * im.height > MAX_PIXELS:
            raise SignatureError("That picture is too large. Take a normal photo of the signature.")
        im.load()
        return im
    except SignatureError:
        raise
    except Exception:
        raise SignatureError("That file is not a picture the portal can read. Use a photo, a JPG or a PNG.")


def _count(mask, over=127):
    return sum(mask.histogram()[over + 1:])


def _pack(alpha):
    """The ink's shape → a small palette PNG: one colour, 16 strengths."""
    idx = alpha.point(lambda v: int(round(v / 255.0 * _LEVELS)))
    out = Image.frombytes("P", idx.size, idx.tobytes())
    out.putpalette(list(INK) * (_LEVELS + 1))
    buf = io.BytesIO()
    out.save(buf, "PNG", optimize=True, bits=4, transparency=bytes(int(round(i * 255.0 / _LEVELS)) for i in range(_LEVELS + 1)))
    return buf.getvalue()


def _fit(alpha):
    s = min(MAX_W / alpha.width, MAX_H / alpha.height)
    size = (max(1, round(alpha.width * s)), max(1, round(alpha.height * s)))
    out = alpha.resize(size, Image.LANCZOS)
    png = _pack(out)
    while len(png) > MAX_PNG and out.width > 200:           # a very busy picture: a little smaller
        out = out.resize((round(out.width * 0.8), round(out.height * 0.8)), Image.LANCZOS)
        png = _pack(out)
    if len(png) > MAX_PNG:
        raise SignatureError("There is too much in that picture. Photograph only the signature, on plain white paper.")
    return png


def clean_signature(raw):
    im = ImageOps.exif_transpose(_open(raw, _FORMATS))
    if im.mode in ("RGBA", "LA", "PA") or "transparency" in im.info:
        rgba = im.convert("RGBA")
        im = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        im.alpha_composite(rgba)
    g = im.convert("L")
    if min(g.size) < 40:
        raise SignatureError("That picture is too small. Take a closer photo of the signature.")
    g.thumbnail((_WORK, _WORK), Image.LANCZOS)
    pad = Image.new("L", (g.width + 24, g.height + 24), 0)   # so ink at the very edge is kept, and blur has room
    # the paper as it is lit: the brightest nearby, smoothed. Ink is what is darker than that.
    small = g.resize((max(8, g.width // 8), max(8, g.height // 8)), Image.BOX)
    lit = small.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(2))
    ink = ImageChops.subtract(lit.resize(g.size, Image.BICUBIC), g.filter(ImageFilter.GaussianBlur(0.7)))
    # where the paper ends (a table, a finger) the light drops at once; a shadow drops slowly. No ink is read there.
    ends = ImageChops.subtract(lit.point(lambda v: int(v * 0.72)), lit.filter(ImageFilter.MinFilter(21))).point(lambda v: 0 if v else 255)
    ink = ImageChops.multiply(ink, ends.resize(g.size, Image.NEAREST))
    hist, total, seen, peak = ink.histogram(), g.width * g.height, 0, 0
    for v in range(255, -1, -1):                             # how dark the darkest 0.3 % is
        seen += hist[v]
        if seen >= total * 0.003:
            peak = v
            break
    if peak < 30:
        raise SignatureError("I could not find a signature in that picture. Sign with a dark pen on plain white paper.")
    lo, hi = max(16, peak * 0.32), max(40, peak * 0.72)
    alpha = ink.point(lambda v: 0 if v <= lo else 255 if v >= hi else int((v - lo) * 255 / (hi - lo)))
    solid = alpha.filter(ImageFilter.MedianFilter(5)).point(lambda v: 255 if v > 110 else 0)   # without dust
    n, box = _count(solid), solid.getbbox()
    if not box or n < 250 or max(box[2] - box[0], box[3] - box[1]) < 60:
        raise SignatureError("I could not find a signature in that picture. Sign with a dark pen on plain white paper.")
    if n > (box[2] - box[0]) * (box[3] - box[1]) * 0.52 or n > total * 0.45:
        raise SignatureError("That picture is too dark to be a signature. Use plain white paper and good light.")
    near = solid.filter(ImageFilter.MaxFilter(9))            # keep only ink that belongs to a stroke, dust goes
    alpha = ImageChops.multiply(alpha, near)
    pad.paste(alpha, (12, 12))
    return _fit(pad.crop((box[0] + 4, box[1] + 4, box[2] + 20, box[3] + 20)))


def check_signature_png(raw):
    if not raw or len(raw) > MAX_PNG * 2:
        raise SignatureError("That is not a signature picture.")
    im = _open(raw, ("PNG",))
    if im.width > MAX_W or im.height > MAX_H:
        raise SignatureError("That is not a signature picture.")
    alpha = im.convert("RGBA").getchannel("A")
    n = _count(alpha)
    if n < 60 or n > im.width * im.height * 0.6:
        raise SignatureError("That is not a signature picture.")
    png = _pack(alpha)
    if len(png) > MAX_PNG:
        raise SignatureError("That is not a signature picture.")
    return png
