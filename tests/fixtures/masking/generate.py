"""
Generates FICTITIOUS Aadhaar-style specimen images for the masking tests.
Every image is stamped "SPECIMEN - NOT A REAL DOCUMENT"; every number is made
up (checksum-valid so the pipeline treats it like a real one).

Output: <name>.jpg files plus manifest.json with ground-truth digit boxes in
the coordinates of the UPRIGHT image (what the masking pipeline returns).

Usage (Windows fonts, Pillow >= 10):  python tests/fixtures/masking/generate.py
"""
import json
import math
import os
import random

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = "C:/Windows/Fonts/"


def font(name, size):
    return ImageFont.truetype(FONTS + name, size)


class Sheet:
    def __init__(self, w, h, bg=(250, 250, 246)):
        self.img = Image.new("RGB", (w, h), bg)
        self.d = ImageDraw.Draw(self.img)
        self.occurrences = []
        self.qr = []

    def text(self, xy, s, f, fill=(15, 15, 15)):
        self.d.text(xy, s, font=f, fill=fill)

    def number(self, xy, digits, f):
        """Draws '1234 5678 9012' and records a box per digit."""
        text = " ".join([digits[0:4], digits[4:8], digits[8:12]])
        self.d.text(xy, text, font=f, fill=(10, 10, 10))
        x, y = xy
        boxes = []
        for i, ch in enumerate(text):
            if ch == " ":
                continue
            x0 = x + self.d.textlength(text[:i], font=f)
            x1 = x + self.d.textlength(text[: i + 1], font=f)
            _, t, _, b = f.getbbox(ch)
            boxes.append([x0, y + t, x1, y + b])
        self.occurrences.append(boxes)

    def paste_qr(self, xy, size):
        qr = Image.open(os.path.join(HERE, "specimen-qr.png")).convert("RGB").resize((size, size), Image.NEAREST)
        self.img.paste(qr, xy)
        self.qr.append([xy[0], xy[1], xy[0] + size, xy[1] + size])

    def specimen(self, xy, size=22):
        self.text(xy, "SPECIMEN - NOT A REAL DOCUMENT", font("arial.ttf", size), fill=(200, 0, 0))


# ---------------------------------------------------------------- layouts
def front_standard(number="456789012341", occlude=False):
    s = Sheet(1012, 638)
    s.d.rectangle([0, 0, 1012, 90], fill=(255, 153, 51))
    s.text((300, 22), "भारत सरकार", font("Nirmala.ttc", 34), (20, 20, 20))
    s.text((300, 58), "GOVERNMENT OF INDIA", font("arialbd.ttf", 26), (20, 20, 20))
    s.d.rectangle([40, 150, 240, 400], outline=(120, 120, 120), width=3, fill=(215, 215, 215))
    s.text((290, 160), "मीना कुमारी", font("Nirmala.ttc", 30))
    s.text((290, 205), "Meena Kumari", font("arial.ttf", 32))
    s.text((290, 255), "जन्म तिथि/DOB: 14/08/1968", font("Nirmala.ttc", 28))
    s.text((290, 300), "महिला/ FEMALE", font("Nirmala.ttc", 28))
    s.number((300, 480), number, font("arialbd.ttf", 52))
    if occlude:  # glare over the middle group
        glare = Image.new("L", s.img.size, 0)
        ImageDraw.Draw(glare).ellipse([420, 440, 700, 580], fill=255)
        glare = glare.filter(ImageFilter.GaussianBlur(12))
        s.img = Image.composite(Image.new("RGB", s.img.size, (255, 255, 255)), s.img, glare)
        s.d = ImageDraw.Draw(s.img)
    s.d.line([0, 570, 1012, 570], fill=(200, 0, 0), width=4)
    s.specimen((330, 585))
    return s


def front_pvc(number="598765432103"):
    s = Sheet(1012, 638, bg=(245, 247, 250))
    s.d.rectangle([0, 0, 1012, 70], fill=(230, 120, 40))
    s.text((40, 20), "GOVERNMENT OF INDIA", font("segoeuib.ttf", 26), (255, 255, 255))
    s.d.rectangle([800, 110, 970, 330], outline=(120, 120, 120), width=2, fill=(210, 210, 215))
    s.text((40, 110), "Lakshmi Iyer", font("segoeui.ttf", 34))
    s.text((40, 160), "DOB: 21/03/1979", font("segoeui.ttf", 28))
    s.text((40, 200), "FEMALE", font("segoeui.ttf", 28))
    s.paste_qr((560, 100), 210)
    s.number((260, 400), number, font("segoeuib.ttf", 56))
    s.text((300, 480), "VID : 9123 4567 8901 2345", font("segoeui.ttf", 24))
    s.d.line([0, 560, 1012, 560], fill=(200, 0, 0), width=4)
    s.specimen((330, 580))
    return s


def eaadhaar_letter(number="345678901238"):
    s = Sheet(1240, 1754, bg=(255, 255, 255))
    s.text((330, 60), "Unique Identification Authority of India", font("arialbd.ttf", 34))
    s.text((80, 160), "Enrolment No.: 1234/56789/01234", font("arial.ttf", 28))
    s.text((80, 230), "To", font("arial.ttf", 28))
    for i, line in enumerate(["Sunita Devi", "W/O Ramesh Kumar", "House No 21, Gandhi Nagar", "Indore, Madhya Pradesh - 452001", "Mobile: 9876543210"]):
        s.text((80, 275 + i * 42), line, font("arial.ttf", 28))
    s.text((420, 620), "Your Aadhaar No. :", font("arialbd.ttf", 34))
    s.number((390, 680), number, font("arialbd.ttf", 60))
    s.specimen((390, 780), 26)
    s.d.line([60, 900, 1180, 900], fill=(120, 120, 120), width=2)
    # cut-out card at the bottom of the letter
    s.d.rectangle([120, 960, 1120, 1560], outline=(60, 60, 60), width=3)
    s.text((380, 990), "GOVERNMENT OF INDIA", font("arialbd.ttf", 30))
    s.d.rectangle([160, 1060, 360, 1310], outline=(120, 120, 120), width=2, fill=(220, 220, 220))
    s.text((420, 1070), "Sunita Devi", font("arial.ttf", 34))
    s.text((420, 1125), "DOB: 05/11/1972", font("arial.ttf", 30))
    s.text((420, 1175), "FEMALE", font("arial.ttf", 30))
    s.number((400, 1400), number, font("arialbd.ttf", 54))
    s.specimen((420, 1500), 24)
    return s


def front_old_yob(number="623456789016"):
    s = Sheet(1012, 638, bg=(252, 250, 240))
    s.text((330, 30), "GOVERNMENT OF INDIA", font("timesbd.ttf", 30))
    s.d.rectangle([40, 120, 230, 360], outline=(120, 120, 120), width=2, fill=(215, 215, 215))
    s.text((280, 130), "Kamla Bai", font("times.ttf", 34))
    s.text((280, 180), "Father : Mohan Lal", font("times.ttf", 28))
    s.text((280, 225), "Year of Birth : 1955", font("times.ttf", 28))
    s.text((280, 270), "Female", font("times.ttf", 28))
    s.number((300, 460), number, font("timesbd.ttf", 54))
    s.d.line([0, 560, 1012, 560], fill=(200, 0, 0), width=4)
    s.specimen((330, 580))
    return s


# ---------------------------------------------------------------- photo effects
def rotate_point(x, y, w, h, nw, nh, angle):
    t = math.radians(angle)
    dx, dy = x - w / 2, y - h / 2
    return nw / 2 + dx * math.cos(t) + dy * math.sin(t), nh / 2 - dx * math.sin(t) + dy * math.cos(t)


def transform_box(box, w, h, nw, nh, angle, offset):
    xs, ys = [], []
    for x, y in [(box[0], box[1]), (box[2], box[1]), (box[0], box[3]), (box[2], box[3])]:
        px, py = rotate_point(x, y, w, h, nw, nh, angle)
        xs.append(px + offset[0])
        ys.append(py + offset[1])
    return [min(xs), min(ys), max(xs), max(ys)]


def photograph(sheet, tilt=0.0, seed=1, blur=1.0, dim=True):
    """Simulates a phone photo: tilt on a table, blur, noise, low contrast."""
    random.seed(seed)
    w, h = sheet.img.size
    rotated = sheet.img.rotate(tilt, expand=True, resample=Image.BICUBIC, fillcolor=(95, 80, 70))
    nw, nh = rotated.size
    offset = (110, 130)
    canvas = Image.new("RGB", (nw + 230, nh + 260), (95, 80, 70))
    canvas.paste(rotated, offset)
    canvas = canvas.filter(ImageFilter.GaussianBlur(blur))
    px = canvas.load()
    for _ in range(canvas.width * canvas.height // 12):
        x, y = random.randrange(canvas.width), random.randrange(canvas.height)
        r, g, b = px[x, y]
        n = random.randint(-35, 35)
        px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))
    if dim:
        canvas = canvas.point(lambda v: int(55 + v * 0.68))
    t = lambda box: transform_box(box, w, h, nw, nh, tilt, offset)
    occurrences = [[t(b) for b in occ] for occ in sheet.occurrences]
    qr = [t(b) for b in sheet.qr]
    return canvas, occurrences, qr


ORIENT = {0: None, 90: Image.ROTATE_270, 180: Image.ROTATE_180, 270: Image.ROTATE_90}  # clockwise turn of the photo


def save(manifest, name, image, occurrences, qr, number, expect, layout, turned=0):
    upright_size = image.size
    if ORIENT[turned] is not None:
        image = image.transpose(ORIENT[turned])
    image.save(os.path.join(HERE, name + ".jpg"), quality=88)
    manifest.append({
        "file": name + ".jpg",
        "layout": layout,
        "turned": turned,
        "expect": expect,
        "number": number,
        "uprightSize": list(upright_size),
        "occurrences": [[[round(v, 1) for v in b] for b in occ] for occ in occurrences],
        "qr": [[round(v, 1) for v in b] for b in qr],
    })


def main():
    m = []
    std = front_standard()
    for turned in (0, 90, 180, 270):
        save(m, f"standard-flat-{turned}", std.img.copy(), std.occurrences, std.qr, "456789012341", "auto", "front-standard", turned)
    for tilt, seed in ((4, 2), (-7, 3)):
        img, occ, qr = photograph(front_standard(), tilt=tilt, seed=seed)
        save(m, f"standard-photo-tilt{tilt:+d}", img, occ, qr, "456789012341", "auto", "front-standard")
    img, occ, qr = photograph(front_standard(), tilt=-3, seed=4)
    save(m, "standard-photo-turned90", img, occ, qr, "456789012341", "auto", "front-standard", 90)

    pvc = front_pvc()
    for turned in (0, 270):
        save(m, f"pvc-qr-{turned}", pvc.img.copy(), pvc.occurrences, pvc.qr, "598765432103", "auto", "front-pvc-with-qr", turned)

    letter = eaadhaar_letter()
    for turned in (0, 180):
        save(m, f"eaadhaar-letter-{turned}", letter.img.copy(), letter.occurrences, letter.qr, "345678901238", "auto", "e-aadhaar-letter", turned)

    old = front_old_yob()
    for turned in (0, 90):
        save(m, f"old-yob-{turned}", old.img.copy(), old.occurrences, old.qr, "623456789016", "auto", "front-old-year-of-birth", turned)

    occluded = front_standard(occlude=True)
    save(m, "occluded-glare-0", occluded.img, occluded.occurrences, occluded.qr, "456789012341", "manual", "front-standard-glare")

    with open(os.path.join(HERE, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(m, fh, indent=1)
    print(f"{len(m)} specimen images written")


if __name__ == "__main__":
    main()
