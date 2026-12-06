import re,base64,os,sys,glob,io
from PIL import Image
R=sys.argv[1]
def uri(path,mime):
    data=open(path,'rb').read()
    if mime=='image/webp':
        im=Image.open(path); b=os.path.basename(path)
        mw=200 if b.startswith('dish-') else 420 if b.startswith('bottle-') and '-480' in b else 1100 if b.startswith('hero-bar') else 600
        if im.width>mw: im=im.resize((mw,round(im.height*mw/im.width)),Image.LANCZOS)
        buf=io.BytesIO(); im.save(buf,'WEBP',quality=56,method=6); 
        if len(buf.getvalue())<len(data): data=buf.getvalue()
    return f"data:{mime};base64,"+base64.b64encode(data).decode()
def mime(f): return {'webp':'image/webp','png':'image/png','jpg':'image/jpeg','woff2':'font/woff2'}[f.rsplit('.',1)[1]]
names={'a':'bruder-concept-a-taproom','b':'bruder-concept-b-tropical','c':'bruder-concept-c-table','dashboard':'bruder-owner-view'}
for c,out in names.items():
    s=open(f"{R}/{c}/index.html").read()
    css=open(f"{R}/shared/base.css").read()
    s=s.replace('<link rel="stylesheet" href="../shared/base.css">','<style>'+css+'</style>')
    s=re.sub(r'<link rel="preload"[^>]*>\n?','',s)
    for js in ['data','app']:
        s=s.replace(f'<script src="../shared/{js}.js"></script>','<script>'+open(f"{R}/shared/{js}.js").read()+'</script>')
    s=re.sub(r'url\(\.\./fonts/([^)]+)\)',lambda m:'url('+uri(f"{R}/fonts/{m.group(1)}",'font/woff2')+')',s)
    s=re.sub(r'\s(srcset|sizes)="[^"]*"','',s)
    s=re.sub(r'<source[^>]*>','',s)
    # images: static refs + everything data.js can ask for
    used=set(re.findall(r'\.\./img/([\w.-]+\.(?:webp|png))',s))
    if c in('a','b'):
        for f in glob.glob(f"{R}/img/dish-*.webp")+glob.glob(f"{R}/img/award-*.webp")+glob.glob(f"{R}/img/bottle-*-480.webp")+[f"{R}/img/icon.png"]: used.add(os.path.basename(f))
        if c=='b': used.add('bottle-lulo.webp')
    if c=='c':
        for f in glob.glob(f"{R}/img/award-*.webp"): used.add(os.path.basename(f))
    m='{'+','.join(f'"{f}":"{uri(R+"/img/"+f,mime(f))}"' for f in sorted(used))+'}'
    shim='<script>(function(){var M='+m+';function fix(i){var s=i.getAttribute&&i.getAttribute("src");if(s&&s.indexOf("../img/")===0){var f=s.slice(7);if(M[f])i.src=M[f]}}function scan(n){if(n.nodeType!==1)return;if(n.tagName==="IMG")fix(n);n.querySelectorAll&&n.querySelectorAll("img").forEach(fix)}new MutationObserver(function(ms){ms.forEach(function(x){x.addedNodes.forEach(scan);if(x.type==="attributes")fix(x.target)})}).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["src"]});document.addEventListener("DOMContentLoaded",function(){scan(document.body);document.querySelectorAll(\'a[href^="../"]\').forEach(function(a){a.removeAttribute("href")})})})();</script>'
    s=s.replace('<link rel="icon" href="../img/icon.png">','')
    s=re.sub(r'<meta property="og:image"[^>]*>\n?','',s)
    s=s.replace('</head>','<style>.demo-ribbon nav,header nav a[href^="../"]{display:none!important}</style>'+shim+'</head>')
    s=s.replace(' This request now shows in the <a href="../dashboard/">owner view</a>.','')
    open(f"{R}/previews/{out}.html",'w').write(s); print(out, len(s)//1024,'KB')
