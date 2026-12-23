(() => {
  'use strict';
  const people = [
    { id:'farid', name:'Farid Khan', years:'1948–2020', meta:'1948–2020 · Deceased', initials:'FK', tone:'cool', parents:[], partners:['salma'], children:['omar','leila'], siblings:[] },
    { id:'salma', name:'Salma Khan', years:'Born 1952', meta:'Born 1952 · Living', initials:'SK', tone:'warm', parents:[], partners:['farid'], children:['omar','leila'], siblings:[] },
    { id:'omar', name:'Omar Khan', years:'Born 1978', meta:'Born 1978 · Living', initials:'OK', tone:'cool', parents:['farid','salma'], partners:['amina'], children:['sami','hana'], siblings:['leila'] },
    { id:'amina', name:'Amina Khan', years:'Born 1981', meta:'Born 1981 · Living', initials:'AK', tone:'warm', parents:[], partners:['omar'], children:['sami','hana'], siblings:[] },
    { id:'leila', name:'Leila Khan', years:'Born 1983', meta:'Born 1983 · Living', initials:'LK', tone:'warm', parents:['farid','salma'], partners:[], children:[], siblings:['omar'] },
    { id:'sami', name:'Sami Khan', years:'Born 2008', meta:'Born 2008 · Living', initials:'SK', tone:'cool', parents:['omar','amina'], partners:[], children:[], siblings:['hana'] },
    { id:'hana', name:'Hana Khan', years:'Born 2012', meta:'Born 2012 · Living', initials:'HK', tone:'warm', parents:['omar','amina'], partners:[], children:[], siblings:['sami'] }
  ];
  const byId = Object.fromEntries(people.map(person => [person.id, person]));
  const stage = document.getElementById('tree-stage');
  const scaleContainer = document.getElementById('tree-scale');
  const viewport = document.getElementById('tree-viewport');
  const detail = document.getElementById('person-detail');
  const search = document.getElementById('person-search');
  const results = document.getElementById('search-results');
  let selected = 'omar', mode = 'branch', zoom = 1;

  function el(tag, classes, text) {
    const node = document.createElement(tag);
    if (classes) node.className = classes;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function avatar(person, extra='') {
    return el('span', 'avatar ' + person.tone + ' ' + extra, person.initials);
  }
  function makeLine(x1,y1,x2,y2,kind='') {
    const line = el('div', 'connector ' + kind);
    line.style.left = Math.min(x1,x2) + 'px';
    line.style.top = Math.min(y1,y2) + 'px';
    line.style.width = Math.max(1.5, Math.abs(x2-x1)) + 'px';
    line.style.height = Math.max(1.5, Math.abs(y2-y1)) + 'px';
    line.setAttribute('aria-hidden','true');
    stage.append(line);
  }
  function renderTree() {
    stage.replaceChildren();
    const whole = mode === 'whole';
    const positions = whole ? {farid:[97,27],salma:[265,27],omar:[13,140],amina:[181,140],leila:[349,140],sami:[13,253],hana:[181,253]} : {farid:[97,27],salma:[265,27],omar:[97,140],amina:[265,140],sami:[97,253],hana:[265,253]};
    const port = id => positions[id][0] + 71;
    for (const [label, y] of [['Grandparents',5],['Parents',118],['Children',231]]) {
      const l = el('span','generation-label',label);
      l.style.top = y+'px';
      stage.append(l);
    }
    const marriage = (one,two) => {
      const y=positions[one][1]+31.5, left=positions[one][0]+142, right=positions[two][0];
      makeLine(left,y,right,y,'marriage');
      return {x:(left+right)/2,y};
    };
    const ancestors=marriage('farid','salma');
    const couple=marriage('omar','amina');
    const parentBranch=111, childrenBranch=228;
    makeLine(ancestors.x,ancestors.y,ancestors.x,parentBranch);
    makeLine(port('omar'),parentBranch,whole ? port('leila') : ancestors.x,parentBranch);
    makeLine(port('omar'),parentBranch,port('omar'),140);
    if(whole) makeLine(port('leila'),parentBranch,port('leila'),140);
    makeLine(couple.x,couple.y,couple.x,childrenBranch);
    makeLine(port('sami'),childrenBranch,port('hana'),childrenBranch);
    makeLine(port('sami'),childrenBranch,port('sami'),253);
    makeLine(port('hana'),childrenBranch,port('hana'),253);

    Object.entries(positions).forEach(([id,[x,y]]) => {
      const person = byId[id];
      const b=el('button','person-node'+(selected===id?' selected':''));
      b.type='button';
      b.dataset.person=id;
      b.setAttribute('aria-pressed',String(selected===id));
      b.setAttribute('aria-label',person.name+', '+person.years);
      b.style.left=x+'px'; b.style.top=y+'px';
      const text=el('span','node-text');
      text.append(el('strong','',person.name),el('small','',person.years));
      b.append(avatar(person),text);
      b.addEventListener('click',()=>selectPerson(id,false));
      stage.append(b);
    });
    document.getElementById('tree-count').textContent=Object.keys(positions).length+' people · 3 generations';
    document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
    updateZoom();
  }
  function renderDetail() {
    const p=byId[selected];
    const profile=el('div','detail-profile');
    profile.append(avatar(p,'detail-avatar'),el('h3','detail-name',p.name),el('p','detail-meta',p.meta));
    const section=el('div','detail-section');
    section.append(el('h4','','Family links'));
    const grid=el('div','relation-grid');
    for (const [label,ids] of [['Parents',p.parents],['Partner',p.partners],['Siblings',p.siblings],['Children',p.children]]) {
      if(!ids.length) continue;
      const group=el('div','relation-group');
      group.append(el('span','relation-label',label));
      for(const id of ids){
        const b=el('button','relation-btn',byId[id].name);
        b.type='button';
        b.addEventListener('click',()=>selectPerson(id,true));
        group.append(b);
      }
      grid.append(group);
    }
    section.append(grid);
    detail.replaceChildren(profile,section);
  }
  function selectPerson(id, scrollToNode=false) {
    if(!byId[id]) return;
    if(id==='leila' && mode==='branch'){
      mode='whole'; selected=id; renderTree();
    } else {
      selected=id;
      stage.querySelectorAll('.person-node').forEach(n=>{
        const active=n.dataset.person===id;
        n.classList.toggle('selected',active);
        n.setAttribute('aria-pressed',String(active));
      });
    }
    renderDetail();
    if(scrollToNode) {
      const node=Array.from(stage.querySelectorAll('.person-node')).find(n=>n.dataset.person===id);
      if(node) {
        const pane=viewport.getBoundingClientRect(), rect=node.getBoundingClientRect();
        // Keep navigation local to the preview so search does not jump the page.
        viewport.scrollLeft+=rect.left<pane.left ? rect.left-pane.left-8 : rect.right>pane.right ? rect.right-pane.right+8 : 0;
        viewport.scrollTop+=rect.top<pane.top ? rect.top-pane.top-8 : rect.bottom>pane.bottom ? rect.bottom-pane.bottom+8 : 0;
        node.focus({preventScroll:true});
      }
    }
  }
  function updateZoom() {
    const fit=Math.min(1,viewport.clientWidth/504);
    const value=fit*zoom;
    stage.style.transform='scale('+value+')';
    scaleContainer.style.width=504*value+'px';
    scaleContainer.style.height=340*value+'px';
    document.getElementById('zoom-level').textContent=Math.round(zoom*100)+'%';
    document.getElementById('zoom-in').disabled=zoom>=1.6;
    document.getElementById('zoom-out').disabled=zoom<=.7;
  }
  document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{
    mode=b.dataset.mode;
    if(mode==='branch' && selected==='leila') selected='omar';
    renderTree(); renderDetail();
  }));
  function showResults() {
    const q=search.value.trim().toLowerCase();
    results.replaceChildren();
    if(!q){ closeResults(); return; }
    const matches=people.filter(p=>p.name.toLowerCase().includes(q));
    if(matches.length){
      matches.forEach(p=>{
        const b=el('button','',p.name);
        b.type='button';
        b.addEventListener('click',()=>{search.value='';closeResults();selectPerson(p.id,true);});
        results.append(b);
      });
    }else results.append(el('p','','No matching people.'));
    results.hidden=false;
    search.setAttribute('aria-expanded','true');
  }
  function closeResults(){ results.hidden=true;search.setAttribute('aria-expanded','false'); }
  search.addEventListener('input',showResults);
  search.addEventListener('focus',showResults);
  search.addEventListener('keydown',e=>{
    if(e.key==='Escape') closeResults();
    if(e.key==='ArrowDown' && !results.hidden){e.preventDefault();results.querySelector('button')?.focus();}
    if(e.key==='Enter' && !results.hidden){e.preventDefault();results.querySelector('button')?.click();}
  });
  results.addEventListener('keydown',e=>{
    if(e.key==='Escape') {search.focus();closeResults();}
    if(e.key==='ArrowDown' || e.key==='ArrowUp'){
      e.preventDefault();
      const buttons=[...results.querySelectorAll('button')];
      const next=buttons.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1);
      if(next<0)search.focus(); else buttons[Math.min(next,buttons.length-1)]?.focus();
    }
  });
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.search-wrap'))closeResults();});
  document.querySelector('.search-wrap').addEventListener('focusout',e=>{if(!e.relatedTarget?.closest('.search-wrap')) closeResults();});
  document.getElementById('zoom-in').addEventListener('click',()=>{zoom=Math.min(1.6,Math.round((zoom+.15)*100)/100);updateZoom();});
  document.getElementById('zoom-out').addEventListener('click',()=>{zoom=Math.max(.7,Math.round((zoom-.15)*100)/100);updateZoom();});
  document.getElementById('zoom-reset').addEventListener('click',()=>{zoom=1;updateZoom();viewport.scrollTo(0,0);});
  if('ResizeObserver' in window) new ResizeObserver(updateZoom).observe(viewport);
  else window.addEventListener('resize',updateZoom);

  const menu=document.querySelector('.menu-toggle'),nav=document.getElementById('navigation');
  function toggleMenu(open){
    menu.setAttribute('aria-expanded',String(open));
    menu.setAttribute('aria-label',open?'Close menu':'Open menu');
    nav.classList.toggle('open',open);
  }
  menu.addEventListener('click',()=>toggleMenu(menu.getAttribute('aria-expanded')!=='true'));
  nav.querySelectorAll('a').forEach(link=>link.addEventListener('click',()=>toggleMenu(false)));
  document.addEventListener('keydown',e=>{if(e.key==='Escape' && menu.getAttribute('aria-expanded')==='true'){toggleMenu(false);menu.focus();}});
  document.querySelectorAll('.app-link').forEach(a=>{
    if(window.SHAJRA_CONFIG?.appUrl) a.href=window.SHAJRA_CONFIG.appUrl;
  });

  renderTree(); renderDetail();
})();
