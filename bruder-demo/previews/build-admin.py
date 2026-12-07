"""Build previews/bruder-admin-preview.html: the admin page as one self-contained file (keep it well under 1 MB)."""
import base64, io, os, re
from PIL import Image
H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s = open(os.path.join(H, 'admin/index.html')).read()
def b64(b): return base64.b64encode(b).decode()
def pic(path, w, fmt='AVIF', q=40):
    im = Image.open(os.path.join(H, path)); im.thumbnail((w, w * 4))
    if fmt == 'AVIF' and im.mode not in ('RGB', 'RGBA'): im = im.convert('RGBA')
    buf = io.BytesIO(); im.save(buf, fmt, quality=q); return 'data:image/%s;base64,%s' % (fmt.lower(), b64(buf.getvalue()))
logo = pic('img/logo-white-wordmark.webp', 300, 'WEBP', 80)
s = s.replace('../img/logo-white-wordmark.webp', logo).replace('../img/icon.png', pic('img/icon.png', 96, 'PNG'))
s = re.sub(r'url\(\.\./fonts/([^)]+)\)', lambda m: 'url(data:font/woff2;base64,%s)' % b64(open(os.path.join(H, 'fonts', m.group(1)), 'rb').read()), s)
data = open(os.path.join(H, 'shared/data.js')).read()
names = sorted(set(re.findall(r'img:\s*"(food-[a-z0-9-]+)"', data)) | {'beer-' + i for i in re.findall(r'\bid:\s*"([a-z0-9-]+)"', data) if os.path.exists(os.path.join(H, 'img/beer-%s-480.webp' % i))})
imgs = ','.join('"%s":"%s"' % (n, pic('img/%s-480.webp' % n, 96)) for n in names)
s = s.replace('<script src="../shared/data.js"></script>', '<script>' + data + '</script>\n<script>window.IMGS={' + imgs + '}</script>')
out = os.path.join(H, 'previews/bruder-admin-preview.html'); open(out, 'w').write(s)
print('images', len(names), 'KB', os.path.getsize(out) // 1024)
