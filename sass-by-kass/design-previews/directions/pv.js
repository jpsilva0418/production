/* Shared preview behaviour: switcher, drifting strips, rotating quotes, reveal, menu. */
(function(){
  var d=document, root=d.documentElement; root.classList.remove('nojs'); root.classList.add('js');
  var reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cur=d.body.getAttribute('data-v');

  // switcher
  var pill=d.createElement('div'); pill.className='pv-pill'; pill.setAttribute('role','navigation'); pill.setAttribute('aria-label','Design previews');
  var h='<small>Design preview &middot; not the official site</small><nav>';
  for(var i=1;i<=4;i++) h+='<a href="v'+i+'.html"'+(String(i)===cur?' aria-current="page"':'')+' aria-label="Direction '+i+'">'+i+'</a>';
  h+='<a href="index.html">All</a></nav>'; pill.innerHTML=h; d.body.appendChild(pill);

  // inner pages are not part of these previews
  var toast=d.createElement('div'); toast.className='pv-toast'; toast.setAttribute('role','status'); d.body.appendChild(toast); var tt;
  d.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a[data-soon]'); if(!a) return; e.preventDefault();
    toast.textContent=a.getAttribute('data-soon')+' opens her existing page. It takes on this look once a direction is chosen.';
    toast.classList.add('on'); clearTimeout(tt); tt=setTimeout(function(){toast.classList.remove('on')},3800);
  });

  // drifting strips
  [].forEach.call(d.querySelectorAll('[data-drift]'),function(el){
    if(reduce) return;
    var kids=[].slice.call(el.children); if(!kids.length) return;
    kids.forEach(function(k){var c=k.cloneNode(true); c.setAttribute('aria-hidden','true'); c.setAttribute('inert',''); c.setAttribute('data-clone',''); [].forEach.call(c.querySelectorAll('a,button'),function(x){x.tabIndex=-1}); el.appendChild(c)});
    var speed=parseFloat(el.getAttribute('data-drift'))||28, hold=0, last=0, vis=true, x=0;
    function setW(){return kids.reduce(function(s,k){return s+k.getBoundingClientRect().width},0)+parseFloat(getComputedStyle(el).columnGap||0)*kids.length}
    var pause=function(ms){hold=performance.now()+(ms||2500)};
    el.addEventListener('pointerenter',function(e){if(e.pointerType==='mouse') hold=Infinity});
    el.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse') hold=0});
    el.addEventListener('touchstart',function(){hold=Infinity},{passive:true});
    el.addEventListener('touchend',function(){pause(3000)},{passive:true});
    el.addEventListener('wheel',function(){pause(2500)},{passive:true});
    el.addEventListener('focusin',function(){hold=Infinity}); el.addEventListener('focusout',function(){hold=0});
    if('IntersectionObserver' in window) new IntersectionObserver(function(es){vis=es[0].isIntersecting}).observe(el);
    function tick(t){
      var dt=Math.min(64,t-(last||t)); last=t;
      if(vis&&!d.hidden&&t>hold){ var w=setW(); if(Math.abs(el.scrollLeft-x)>2) x=el.scrollLeft; x+=speed*dt/1000; if(x>=w) x-=w; el.scrollLeft=x; }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });

  // rotating quotes
  [].forEach.call(d.querySelectorAll('[data-quotes]'),function(box){
    var qs=[].slice.call(box.querySelectorAll('[data-q]')), dots=[].slice.call(box.querySelectorAll('[data-qd]')), n=0, held=false, t0=Date.now();
    function show(i){n=(i+qs.length)%qs.length; qs.forEach(function(q,k){q.classList.toggle('on',k===n); q.setAttribute('aria-hidden',k===n?'false':'true')});
      dots.forEach(function(b,k){if(k===n) b.setAttribute('aria-current','true'); else b.removeAttribute('aria-current')}); t0=Date.now()}
    dots.forEach(function(b,k){b.addEventListener('click',function(){show(k)})});
    [].forEach.call(box.querySelectorAll('[data-qprev]'),function(b){b.addEventListener('click',function(){show(n-1)})});
    [].forEach.call(box.querySelectorAll('[data-qnext]'),function(b){b.addEventListener('click',function(){show(n+1)})});
    box.addEventListener('pointerenter',function(e){if(e.pointerType==='mouse') held=true}); box.addEventListener('pointerleave',function(){held=false});
    box.addEventListener('focusin',function(){held=true}); box.addEventListener('focusout',function(){held=false});
    show(0);
    if(!reduce) setInterval(function(){ if(held||d.hidden){t0=Date.now();return} if(Date.now()-t0>6500) show(n+1) },500);
  });

  // reveal
  var rv=[].slice.call(d.querySelectorAll('[data-rv]'));
  if(reduce||!('IntersectionObserver' in window)) rv.forEach(function(e){e.classList.add('in')});
  else { var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in'); io.unobserve(e.target)}})},{rootMargin:'0px 0px -6% 0px'}); rv.forEach(function(e){io.observe(e)}) }

  // phone menu
  var mb=d.querySelector('[data-menu-btn]'), mn=d.querySelector('[data-menu]');
  if(mb&&mn){
    var setM=function(o){mn.classList.toggle('open',o); mb.setAttribute('aria-expanded',o?'true':'false'); d.body.style.overflow=o?'hidden':''; if(!o) mb.focus()};
    mb.addEventListener('click',function(){setM(!mn.classList.contains('open'))});
    [].forEach.call(mn.querySelectorAll('[data-menu-close],a'),function(x){x.addEventListener('click',function(){mn.classList.contains('open')&&setM(false)})});
    d.addEventListener('keydown',function(e){if(e.key==='Escape'&&mn.classList.contains('open')) setM(false)});
  }
})();
