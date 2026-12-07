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
function evCard(e,i){var when=B.fmtDate(e.date)+" · "+B.t12(e.time);return '<article class="ev'+(i===0?" next":"")+'"><img src="'+IMG+EVIMG[e.dow]+'.webp" loading="lazy" alt=""><span class="day">'+(i===0?"Next up · ":"")+B.fmtDate(e.date,{weekday:"long"})+'</span><span class="date">'+B.fmtDate(e.date,{month:"short",day:"numeric"})+"</span><h3>"+e.name+"</h3><p>"+e.blurb+'</p><button class="btn sm '+(i===0?"":"ghost")+'" data-book="event" data-opts=\''+JSON.stringify({name:e.name,when:when,date:B.iso(e.date)}).replace(/'/g,"&#39;")+"'>Save a spot</button><button class=\"cal\" data-cal=\""+e.dow+"\">+ Add to calendar</button></article>"}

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

/* tonight at Bruder (home, under the hero) */
fill("[data-tonight]",function(){var st=B.status(),ev=up.filter(function(e){return B.iso(e.date)===B.iso(new Date())})[0],nx=up[0];
 return '<span class="dot'+(st.open?" on":"")+'"></span><b>'+(ev?"Tonight at Bruder":"Next at Bruder")+'</b><span class="tn">'+(ev?ev.short:nx.short+" · "+B.fmtDate(nx.date,{weekday:"long"}))+'</span><span class="ts">'+st.text+'</span><i>→</i>'});

/* find your beer: three taps to one beer */
var QZ=[{q:"What sounds good right now?",k:"tag",o:[["light","Light & crisp"],["fruity","Fruity & tropical"],["hoppy","Hoppy & bright"],["dark","Dark & rich"]]},
 {q:"How strong?",k:"abv",o:[["easy","Easy-going (under 5.5%)"],["mid","In the middle"],["bold","Bold (7% and up)"]]},
 {q:"Drinking it with…",k:"food",o:[["food","Food"],["solo","Just the beer"]]}];
function quiz(){var A={},step=0,card;
 function band(b){return b.abv<5.5?"easy":b.abv<7?"mid":"bold"}
 function pick(){var best=null,bs=-1;D.beers.forEach(function(b,i){var sc=(b.tags.indexOf(A.tag)>=0?4:0)+(band(b)===A.abv?2:0)+(A.food==="food"&&B.dishesFor(b.id).length?1:0)-(i*.01);if(sc>bs){bs=sc;best=b}});return best}
 function draw(){if(step<QZ.length){var Q=QZ[step];card.innerHTML=card.innerHTML.split('<div class="qz"')[0]+'<div class="qz"><p class="bk-eyebrow">Find your beer · '+(step+1)+' / 3</p><h2>'+Q.q+'</h2><div class="qo">'+Q.o.map(function(o){return '<button data-a="'+o[0]+'">'+o[1]+"</button>"}).join("")+'</div><div class="qbar"><i style="width:'+((step)/3*100)+'%"></i></div></div>';return}
  var b=pick(),ds=B.dishesFor(b.id);B.track("quiz:"+b.id);
  card.innerHTML=card.innerHTML.split('<div class="qz"')[0]+'<div class="qz done"><img class="oi" src="'+IMG+"beer-"+b.id+'.webp" alt="Bruder '+b.name+'"><p class="bk-eyebrow">Your beer</p><h2>'+b.name+'</h2><p class="bk-sub">'+meta(b)+" · "+B.money(b.price)+'</p><p class="qline">'+b.line+"</p>"+(A.food==="food"&&ds.length?'<p class="qpair">Goes great with <b>'+ds[0].n+"</b>"+(ds[1]?" or <b>"+ds[1].n+"</b>":"")+"</p>":"")+'<div class="row"><button class="btn" data-book="order" data-opts=\''+JSON.stringify({name:b.name,price:B.money(b.price),kind:"beer",img:IMG+"beer-"+b.id+".webp",toast:b.toast||""}).replace(/'/g,"&#39;")+'\'>Order it</button><button class="btn ghost" data-again>Try again</button></div></div>'}
 card=B.sheet("","Find your beer");draw();
 card.addEventListener("click",function(e){var o=e.target.closest("[data-a]");if(o){A[QZ[step].k]=o.getAttribute("data-a");step++;draw();return}if(e.target.closest("[data-again]")){A={};step=0;draw()}})}
document.addEventListener("click",function(e){if(e.target.closest("[data-quiz]")){e.preventDefault();quiz();B.track("quiz:open")}});

/* add to calendar */
function ics(e){var d=new Date(e.date),t=e.time.split(":"),z=function(n){return(n<10?"0":"")+n};d.setHours(+t[0],+t[1],0,0);var end=new Date(d.getTime()+2*36e5);
 var f=function(x){return x.getFullYear()+z(x.getMonth()+1)+z(x.getDate())+"T"+z(x.getHours())+z(x.getMinutes())+"00"};
 return {start:f(d),end:f(end),file:"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Bruder//Events//EN\r\nBEGIN:VEVENT\r\nUID:"+f(d)+"-"+e.dow+"@usbruder.com\r\nDTSTART;TZID=America/New_York:"+f(d)+"\r\nDTEND;TZID=America/New_York:"+f(end)+"\r\nSUMMARY:"+e.name+" at Bruder\r\nLOCATION:Bruder Brewery & Kitchen, 1280 Oviedo Mall Blvd, Space 1095, Oviedo, FL 32765\r\nDESCRIPTION:"+e.blurb+"\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"}}
document.addEventListener("click",function(ev){var c=ev.target.closest("[data-cal]");if(!c)return;ev.preventDefault();var e=up.filter(function(x){return String(x.dow)===c.getAttribute("data-cal")})[0];if(!e)return;var x=ics(e);
 var g="https://calendar.google.com/calendar/render?action=TEMPLATE&text="+encodeURIComponent(e.name+" at Bruder")+"&dates="+x.start+"/"+x.end+"&ctz=America/New_York&location="+encodeURIComponent("Bruder Brewery & Kitchen, 1280 Oviedo Mall Blvd, Oviedo, FL 32765")+"&details="+encodeURIComponent(e.blurb);
 B.sheet('<p class="bk-eyebrow">Add to calendar</p><h2>'+e.name+'</h2><p class="bk-sub">'+B.fmtDate(e.date,{weekday:"long",month:"long",day:"numeric"})+" · "+B.t12(e.time)+" "+B.ph("time")+'</p><a class="og main" href="data:text/calendar;charset=utf-8,'+encodeURIComponent(x.file)+'" download="bruder-'+e.dow+'.ics" data-track="cal:apple"><b>Apple or Outlook calendar</b><span>Adds it to the calendar on this phone</span><i>→</i></a><a class="og" href="'+g+'" target="_blank" rel="noopener" data-track="cal:google"><b>Google Calendar</b><span>Opens Google Calendar with it filled in</span><i>→</i></a>',"Add to calendar");B.track("cal:open")});

/* gift cards */
document.addEventListener("click",function(e){if(!e.target.closest("[data-gift]"))return;e.preventDefault();B.track("gift:open");
 B.sheet('<img class="oi" src="'+IMG+'friends-cheers-800.webp" alt=""><p class="bk-eyebrow">Gift cards</p><h2>Give a night at Bruder</h2><p class="bk-sub">Good for beer, food and everything in between. The easiest gift for anyone in Oviedo.</p><a class="og main" href="'+D.order.toast+'" target="_blank" rel="noopener" data-track="gift:toast"><b>Buy a gift card online</b><span>Through Bruder’s Toast page · sent by email</span><i>→</i></a><a class="og" href="tel:'+D.tel+'"><b>Or pick one up at the bar</b><span>'+D.phone+'</span><i>→</i></a><p class="bk-fine">'+B.ph("gift card link")+"</p>","Gift cards")});

/* event lineup sign-up */
$$("[data-join]").forEach(function(f){f.addEventListener("submit",function(e){e.preventDefault();var v=f.contact.value.trim(),m=$(".jmsg",f);
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)&&v.replace(/\D/g,"").length<10){m.textContent="Enter an email or a 10-digit phone number.";m.className="jmsg err";f.contact.focus();return}
 B.store({type:"signup",concept:"a",at:Date.now(),contact:v,name:"Website visitor"});B.track("signup");f.innerHTML='<p class="jdone"><b>You’re on the list.</b> The lineup lands every Monday. <span class="ph">demo: nothing sent</span></p>'})});

/* motion: header shrinks on scroll, cards rise in as they enter, rating counts up */
var top=$(".top");addEventListener("scroll",function(){if(top)top.classList.toggle("small",scrollY>40)},{passive:true});
var calm=matchMedia("(prefers-reduced-motion: reduce)").matches;
if(!calm&&"IntersectionObserver" in window){
 var rio=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting){x.target.classList.add("in");rio.unobserve(x.target)}})},{rootMargin:"0px 0px -6% 0px"});
 var groups=[".feat",".dishes",".week",".beers",".quotes",".posts",".gal",".steps",".values",".quick .wrap"];
 groups.forEach(function(g){$$(g).forEach(function(box){[].slice.call(box.children).forEach(function(c,i){c.classList.add("reveal");c.style.setProperty("--i",i%4);rio.observe(c)})})});
 $$("main .head, main .split>*, .private .box, .visit-grid>*, .rev .score, .prose>*, .join .wrap>*").forEach(function(c){c.classList.add("reveal");rio.observe(c)});
 var cio=new IntersectionObserver(function(es){es.forEach(function(x){if(!x.isIntersecting)return;cio.unobserve(x.target);var el=x.target,to=parseFloat(el.textContent),t0=null;
  (function f(t){t0=t0||t;var k=Math.min(1,(t-t0)/1100),v=to*(1-Math.pow(1-k,3));el.textContent=v.toFixed(1);if(k<1)requestAnimationFrame(f)})(performance.now())})},{threshold:.6});
 $$(".score b").forEach(function(b){cio.observe(b)});
}

/* site menu (drawer) */
var dr=$(".drawer");
function drawer(on){dr.classList.toggle("on",on);H.classList.toggle("bk-lock",on);if(on)$(".dx",dr).focus();else{var b=$(".burger");if(b)b.focus()}}
document.addEventListener("click",function(e){if(e.target.closest(".burger"))drawer(true);else if(e.target.closest(".dx")||e.target.closest(".drawer a")||e.target.closest(".drawer [data-book]"))drawer(false)});
document.addEventListener("keydown",function(e){if(e.key==="Enter"&&e.target.matches&&e.target.matches("article[data-book]"))e.target.click();if(e.key==="Escape"&&dr.classList.contains("on"))drawer(false)});

/* single-file preview: pages are sections, links switch between them */
if(window.BUNDLE){
 var titles=window.BUNDLE;
 var go=function(p,hash){if(!titles[p])p="home";cur=p;$$("[data-page]").forEach(function(s){s.hidden=s.getAttribute("data-page")!==p});document.title=window.BLANG&&BLANG.t?BLANG.t(titles[p]):titles[p];
  $$(".top nav a,.drawer nav a").forEach(function(a){if(a.getAttribute("data-go")===p||(p.indexOf("blog")===0&&a.getAttribute("data-go")==="blog"))a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")});
  var t=hash&&document.getElementById(hash);if(t)t.scrollIntoView();else window.scrollTo(0,0);B.track("view:"+p)};
 document.addEventListener("click",function(e){var a=e.target.closest("[data-go]");if(!a)return;e.preventDefault();var h=(a.getAttribute("href")||"").split("#")[1];go(a.getAttribute("data-go"),h)});
 var cur="home";window.BUNDLE_PAGE=function(){return cur};
 var start="home";try{start=sessionStorage.getItem("bruder-page")||"home";sessionStorage.removeItem("bruder-page")}catch(e){}
 go(start);
}
})();
