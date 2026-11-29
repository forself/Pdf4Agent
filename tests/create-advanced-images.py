"""Generate original, non-personal image fixtures for offline UI verification."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

directory = Path(__file__).parent / "fixtures"
directory.mkdir(exist_ok=True)
font_paths = [Path("C:/Windows/Fonts/arialbd.ttf"), Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")]
font_path = next((p for p in font_paths if p.is_file()), None)
if font_path is None:
    raise RuntimeError("Install an Arial or DejaVu Sans Bold font to recreate the OCR fixture")
image = Image.new("RGB", (1800, 1000), "white")
draw = ImageDraw.Draw(image)
font = ImageFont.truetype(str(font_path), 100)
draw.text((100, 160), "OFFLINE OCR TEST", font=font, fill="black")
draw.text((100, 340), "DOCUMENT 2026", font=font, fill="black")
draw.text((100, 520), "HELLO WORLD", font=font, fill="black")
image.save(directory / "advanced-ocr.png", optimize=True)

signature = Image.new("RGBA", (800, 240), (0, 0, 0, 0))
draw = ImageDraw.Draw(signature)
points = [(30, 160), (95, 35), (70, 185), (155, 95), (145, 155), (205, 100), (255, 150), (310, 110), (360, 145), (430, 115), (500, 160), (575, 80), (555, 170), (680, 115), (760, 135)]
draw.line(points, fill=(20, 40, 110, 255), width=9, joint="curve")
signature.save(directory / "advanced-signature.png", optimize=True)
print("Created OCR and signature PNG fixtures")
