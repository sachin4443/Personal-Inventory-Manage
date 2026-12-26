"""Build the Reference Library from a scanned price-guide PDF (run once, on a computer with poppler-utils and tesseract).
   python3 scripts/library-build.py <book-id> <file.pdf> <out-dir>
Writes <out-dir>/<book-id>/p<NNN>.webp (page images, 1240px wide) and <out-dir>/<book-id>/ocr.json
({ pages: [{ n, text }] }). The original PDF is not changed and not copied."""
import json, os, subprocess, sys, tempfile, glob
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageOps, ImageFilter

book, pdf, out = sys.argv[1], sys.argv[2], sys.argv[3]
dst = os.path.join(out, book); os.makedirs(dst, exist_ok=True)
tmp = tempfile.mkdtemp(prefix='lib-')
# the scans are embedded JPEGs: take them as they are (no re-render)
subprocess.run(['pdfimages', '-j', pdf, os.path.join(tmp, 'img')], check=True)
imgs = sorted(glob.glob(os.path.join(tmp, 'img-*')))

def one(arg):
    n, path = arg
    im = Image.open(path).convert('RGB')
    w = 1240
    show = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS) if im.width > w else im
    show.save(os.path.join(dst, 'p%03d.webp' % n), 'WEBP', quality=64, method=6)
    g = ImageOps.autocontrast(im.convert('L'), cutoff=1)
    g = g.resize((g.width * 3 // 2, g.height * 3 // 2), Image.LANCZOS).filter(ImageFilter.SHARPEN)
    pre = os.path.join(tmp, 'ocr-%03d.png' % n); g.save(pre)
    txt = subprocess.run(['tesseract', pre, '-', '--psm', '6', '-l', 'eng'], capture_output=True, text=True).stdout
    return { 'n': n, 'text': txt }

with ThreadPoolExecutor(max_workers=os.cpu_count() or 2) as ex:
    pages = list(ex.map(one, list(enumerate(imgs, start=1))))
json.dump({ 'book': book, 'pages': pages }, open(os.path.join(dst, 'ocr.json'), 'w'), ensure_ascii=False)
print(book, len(pages), 'pages')
