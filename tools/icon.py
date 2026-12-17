"""Regenerate the Kivox launcher artwork with Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1] / "assets"
im = Image.new("RGBA", (512, 512))
d = ImageDraw.Draw(im)
d.rounded_rectangle((4, 4, 508, 508), radius=115, fill="#173c32", outline="#719381", width=5)
d.polygon([(105, 373), (163, 139), (227, 139), (169, 373)], fill="#d2ed99")
d.polygon([(193, 258), (339, 139), (419, 139), (265, 266)], fill="#ebffc3")
d.polygon([(193, 258), (265, 238), (374, 373), (290, 373)], fill="#91c798")
im.save(root / "icon.png")
im.save(root / "icon.ico", sizes=[(i,i) for i in [16,32,48,64,128,256]])
