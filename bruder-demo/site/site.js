/* Bruder site — fills each page from shared/data.js. A block renders only if its container is on the page. */
(function(){var D=BRUDER,$=B.$,$$=B.$$,H=document.documentElement,base=H.getAttribute("data-base")||"../",root=H.getAttribute("data-root")||"",IMG=base+"img/";
function href(p){return root+p}
function slug(s){return s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")}
function fill(sel,fn){$$(sel).forEach(function(el){el.innerHTML=fn(el)})}
function dishImg(d){return d.img?'<img src="'+IMG+d.img+'-480.webp" srcset="'+IMG+d.img+'-480.webp 480w, '+IMG+d.img+'.webp 1000w" sizes="(max-width:700px) 50vw, 400px" loading="lazy" alt="'+d.n+(d.sim?' (photo shows the full-size dish)':'')+'">':""}
function ord(n,p,k,x){x=x||{};return ' data-book="order" tabindex="0" role="button" data-opts=\''+JSON.stringify({name:n,price:B.money(p),kind:k,img:x.img?IMG+x.img+(k==="beer"?"":"")+".webp":"",toast:x.toast||"",sim:!!x.sim}).replace(/'/g,"&#39;")+"'"}
var OB='<span class="ob">Order</span>';
function meta(b){return b.style+" · "+b.abv.toFixed(1)+"% ABV"+(b.ibu?" · "+b.ibu+" IBU":"")}
var EVIMG={2:'friends-mugs',3:'group-table',4:'friends-selfie-700',5:'toast-man',6:'mixed-grill',0:'hero-bar-900'};
function evCard(e,i){var when=B.fmtDate(e.date)+" · "+B.t12(e.time);return '<article class="ev'+(i===0?" next":"")+'"><img src="'+IMG+EVIMG[e.dow]+'.webp" loading="lazy" alt=""><span class="day">'+(i===0?"Next up · ":"")+B.fmtDate(e.date,{weekday:"long"})+'</span><span class="date">'+B.fmtDate(e.date,{month:"short",day:"numeric"})+"</span><h3>"+e.name+"</h3><p>"+e.blurb+'</p><button class="btn sm '+(i===0?"":"ghost")+'" data-book="event" data-opts=\''+JSON.stringify({name:e.name,when:when,date:B.iso(e.date)}).replace(/'/g,"&#39;")+"'>Save a spot</button></article>"}

var ADDR="Bruder Brewery & Kitchen, 1280 Oviedo Mall Blvd, Oviedo, FL 32765",UA=navigator.userAgent,APPLE=/iPhone|iPad|iPod/.test(UA)&&!/CriOS|FxiOS/.test(UA);
var DIR=APPLE?"https://maps.apple.com/?daddr="+encodeURIComponent(ADDR):"https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(ADDR);
$$("[data-dir]").forEach(function(a){a.href=DIR;a.target="_blank";a.rel="noopener"});
$$("[data-gmap]").forEach(function(a){a.href=D.maps;a.target="_blank";a.rel="noopener"});
fill("[data-awards]",function(){return D.awards.map(function(a){return '<li><img src="'+IMG+a.img+'.webp" height="52" loading="lazy" alt="'+a.name+'"></li>'}).join("")});

/* home: featured beers + dishes + next events + quotes */
fill("[data-featbeers]",function(){return ["passion-fruit","lulo","maracuya-ipa","imperial-stout"].map(function(id){var b=B.beer(id);return '<a class="fb" href="#"'+ord(b.name,b.price,"beer",{img:'beer-'+b.id,toast:b.toast})+' style="--c:'+b.color+'"><div class="sw"><img src="'+IMG+"beer-"+b.id+'-480.webp" loading="lazy" alt="Bruder '+b.name+'"></div><div class="t"><h3>'+b.name+"<b>"+B.money(b.price)+"</b></h3><p>"+meta(b)+"</p><em>"+b.line+"</em>"+OB+"</div></a>"}).join("")});
fill("[data-highlights]",function(){return D.highlights.map(function(n){var i=B.item(n);return '<article class="dish"'+ord(i.n,i.p,"food",i)+">"+dishImg(i)+"<div><h3>"+i.n+"<span>"+B.money(i.p)+"</span></h3><p>"+i.d+'</p><p class="pr">Pair with <b>'+B.beer(i.pair[0]).name+"</b></p>"+OB+"</div></article>"}).join("")});
var up=B.upcoming();
fill("[data-nextevents]",function(){return up.slice(0,3).map(evCard).join("")});
fill("[data-allevents]",function(){return up.map(evCard).join("")});
fill("[data-quotes]",function(){return D.reviews.map(function(r){var g=/google/i.test(r.src),h="<blockquote><p>“"+r.q+"”</p><cite><b>"+r.by+"</b>"+r.src+(g?'<span class="more">Read on Google →</span>':"")+"</cite></blockquote>";return g?'<a class="ql" href="'+D.maps+'" target="_blank" rel="noopener" data-track="google-review">'+h+"</a>":h}).join("")});

/* food page */
fill("[data-foodnav]",function(){return D.menu.map(function(c){return '<a href="#'+slug(c.cat)+'">'+c.cat+"</a>"}).join("")});
fill("[data-food]",function(){return D.menu.map(function(c){return '<section class="mcat" id="'+slug(c.cat)+'"><h2>'+c.cat+(c.sub?"<small>"+c.sub+"</small>":"")+'</h2><div class="mlist">'+c.items.map(function(d){return '<article class="mi'+(d.img?"":" noimg")+'"'+ord(d.n,d.p,"food",d)+">"+dishImg(d)+"<div><h3>"+d.n+"<span>"+B.money(d.p)+"</span></h3><p>"+d.d+"</p>"+(d.pair.length?'<div class="pp">'+d.pair.map(function(p){var b=B.beer(p);return '<a href="'+href("beer/")+"#"+b.id+'" data-go="beer"><i style="background:'+b.color+'"></i>'+b.name+"</a>"}).join("")+"</div>":"")+OB+"</div></article>"}).join("")+"</div></section>"}).join("")});

/* beer page */
fill("[data-beers]",function(){return D.beers.map(function(b){var ds=B.dishesFor(b.id);return '<article class="bc" id="'+b.id+'" data-tags="'+b.tags.join(" ")+'"'+ord(b.name,b.price,"beer",{img:'beer-'+b.id,toast:b.toast})+' style="--c:'+b.color+'"><img src="'+IMG+"beer-"+b.id+'-480.webp" width="480" height="480" loading="lazy" alt="Bruder '+b.name+' bottle and glass"><div><h3><span>'+b.name+(b.badge?"<small>"+b.badge+"</small>":"")+"</span><b>"+B.money(b.price)+(b.priceConfirm?" "+B.ph("price"):"")+'</b></h3><p class="meta">'+meta(b)+" · 12 oz</p><em>"+b.line+'</em><p class="n">'+b.note+"</p>"+(ds.length?'<p class="w">Goes with: '+ds.slice(0,3).map(function(d){return d.n}).join(", ")+(ds.length>3?" and "+(ds.length-3)+" more":"")+"</p>":"")+OB+"</div></article>"}).join("")});
var fl=$("[data-filters]");if(fl)fl.addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;$$("button",fl).forEach(function(x){x.setAttribute("aria-pressed",x===b)});var f=b.dataset.f;$$("[data-beers] .bc").forEach(function(t){t.hidden=f!=="all"&&t.dataset.tags.split(" ").indexOf(f)<0});B.track("filter:"+f)});
var pl=$("[data-pairlist]"),po=$("[data-pairout]");
if(pl){var paired=D.beers.filter(function(b){return B.dishesFor(b.id).length});
 pl.innerHTML=paired.map(function(b){return '<button data-beer="'+b.id+'" aria-pressed="false"><i style="background:'+b.color+'"></i>'+b.name+"</button>"}).join("");
 var pick=function(id){var b=B.beer(id),ds=B.dishesFor(id);$$("button",pl).forEach(function(x){x.setAttribute("aria-pressed",x.dataset.beer===id)});po.style.setProperty("--c",b.color);
  po.innerHTML="<h3>"+b.name+'</h3><p class="meta">'+meta(b)+" · "+B.money(b.price)+'</p><p class="line">'+b.line+'</p><ul role="list">'+ds.slice(0,8).map(function(d){return "<li>"+(d.img?'<img src="'+IMG+d.img+'.webp" loading="lazy" alt="">':'<img src="'+IMG+'icon.png" alt="" style="padding:10px">')+"<div><b>"+d.n+"</b><span>"+d.cat+" · "+B.money(d.p)+"</span></div></li>"}).join("")+"</ul>"+(ds.length>8?'<p class="meta" style="margin-top:12px">and '+(ds.length-8)+" more on the food page</p>":"")};
 pl.addEventListener("click",function(e){var b=e.target.closest("button");if(b){pick(b.dataset.beer);B.track("pair")}});pick("passion-fruit")}

/* ask AI about us: opens each assistant with the question already typed */
var AQ=encodeURIComponent("Tell me about Bruder Brewery & Kitchen at 1280 Oviedo Mall Blvd, Oviedo, FL (usbruder.com). What are the best beers and dishes to order, what are the hours, and what do people say about it?");
fill("[data-askai]",function(){return [["ChatGPT","https://chatgpt.com/?q="],["Claude","https://claude.ai/new?q="],["Gemini","https://www.google.com/search?udm=50&q="],["Grok","https://grok.com/?q="],["Perplexity","https://www.perplexity.ai/search?q="]].map(function(a){return '<a href="'+a[1]+AQ+'" target="_blank" rel="noopener" data-track="ask-ai:'+a[0]+'">'+a[0]+"</a>"}).join("")});

/* photos: tap to view large, with links to where more of Bruder's photos live */
var lb=document.createElement("div");lb.className="lb";lb.setAttribute("role","dialog");lb.setAttribute("aria-label","Photo");
lb.innerHTML='<button class="lbx" aria-label="Close">×</button><img alt=""><p><span></span><a href="https://instagram.com/usbruder" target="_blank" rel="noopener" data-track="photo:instagram">More on Instagram</a><a target="_blank" rel="noopener" data-track="photo:google">Photos on Google</a></p>';
document.body.appendChild(lb);$("a:last-child",lb).href=D.maps;
document.addEventListener("click",function(e){var i=e.target.closest(".gal img,.split>img");if(i){$("img",lb).src=i.currentSrc||i.src;$("span",lb).textContent=i.alt;lb.classList.add("on");B.track("photo")}else if(lb.classList.contains("on")&&!e.target.closest(".lb a"))lb.classList.remove("on")});
document.addEventListener("keydown",function(e){if(e.key==="Escape")lb.classList.remove("on")});

/* site menu (drawer) */
var dr=$(".drawer");
function drawer(on){dr.classList.toggle("on",on);H.classList.toggle("bk-lock",on);if(on)$(".dx",dr).focus();else{var b=$(".burger");if(b)b.focus()}}
document.addEventListener("click",function(e){if(e.target.closest(".burger"))drawer(true);else if(e.target.closest(".dx")||e.target.closest(".drawer a")||e.target.closest(".drawer [data-book]"))drawer(false)});
document.addEventListener("keydown",function(e){if(e.key==="Enter"&&e.target.matches&&e.target.matches("article[data-book]"))e.target.click();if(e.key==="Escape"&&dr.classList.contains("on"))drawer(false)});

/* single-file preview: pages are sections, links switch between them */
if(window.BUNDLE){
 var titles=window.BUNDLE;
 var go=function(p,hash){if(!titles[p])p="home";$$("[data-page]").forEach(function(s){s.hidden=s.getAttribute("data-page")!==p});document.title=titles[p];
  $$(".top nav a,.drawer nav a").forEach(function(a){if(a.getAttribute("data-go")===p||(p.indexOf("blog")===0&&a.getAttribute("data-go")==="blog"))a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")});
  var t=hash&&document.getElementById(hash);if(t)t.scrollIntoView();else window.scrollTo(0,0);B.track("view:"+p)};
 document.addEventListener("click",function(e){var a=e.target.closest("[data-go]");if(!a)return;e.preventDefault();var h=(a.getAttribute("href")||"").split("#")[1];go(a.getAttribute("data-go"),h)});
 go("home");
}
})();
