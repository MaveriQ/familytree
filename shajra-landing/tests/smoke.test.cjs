// Dependency-free behavior test: runs the app against a minimal DOM model.
// It is not a substitute for real-browser layout or accessibility testing.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
class Element {
  constructor(tag='div') { this.tag=tag; this.className=''; this.style={}; this.dataset={}; this.children=[]; this.attributes={}; this.listeners={}; this.value=''; this.clientWidth=504; this.hidden=false; this.scrollLeft=0; this.scrollTop=0; }
  set textContent(value){ this.text=String(value); } get textContent(){return this.text||'';}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=[...nodes];}
  setAttribute(k,v){this.attributes[k]=String(v);}
  getAttribute(k){return this.attributes[k]??null;}
  addEventListener(k,fn){(this.listeners[k]??=[]).push(fn);}
  emit(k,event={}){for(const fn of this.listeners[k]??[])fn({target:this,preventDefault(){},...event});}
  click(){this.emit('click');}
  focus(){}
  scrollTo(x,y){this.scrollLeft=x;this.scrollTop=y;}
  getBoundingClientRect(){return {left:0,top:0,right:0,bottom:0};}
  get classList(){return {toggle:(token,force)=>{let set=new Set(this.className.split(/\s+/).filter(Boolean));if(force??!set.has(token))set.add(token);else set.delete(token);this.className=[...set].join(' ');}};}
  querySelectorAll(selector){
    let out=[];
    const match=n=>selector.startsWith('.')?n.className.split(/\s+/).includes(selector.slice(1)):n.tag===selector;
    const search=n=>{for(const child of n.children){if(match(child))out.push(child);search(child);}};
    search(this);return out;
  }
  querySelector(s){return this.querySelectorAll(s)[0]||null;}
}
const ids=Object.fromEntries(['tree-stage','tree-scale','tree-viewport','person-detail','person-search','search-results','tree-count','zoom-level','zoom-in','zoom-out','zoom-reset','navigation'].map(id=>[id,new Element()]));
const branch=new Element('button'), whole=new Element('button'), menu=new Element('button'), searchWrap=new Element(), appLink=new Element('a');
branch.dataset.mode='branch';whole.dataset.mode='whole';
const doc=new Element('document');
doc.getElementById=id=>ids[id];
doc.createElement=tag=>new Element(tag);
doc.querySelector=selector=>({'.menu-toggle':menu,'.search-wrap':searchWrap}[selector]||null);
doc.querySelectorAll=s=>({'[data-mode]':[branch,whole],'.app-link':[appLink]}[s]||[]);
const root=path.join(__dirname,'..');
const context={document:doc,window:{SHAJRA_CONFIG:{appUrl:'/app'},addEventListener(){}},console};
vm.runInNewContext(fs.readFileSync(path.join(root,'app.js'),'utf8'),context);
const people=()=>ids['tree-stage'].querySelectorAll('.person-node');
const selected=()=>ids['person-detail'].querySelector('.detail-name').textContent;
assert.equal(people().length,6);
assert.equal(selected(),'Omar Khan');
whole.click();assert.equal(people().length,7);
people().find(p=>p.dataset.person==='leila').click();
assert.equal(selected(),'Leila Khan');
branch.click();assert.equal(people().length,6);assert.equal(selected(),'Omar Khan');
ids['person-search'].value='hana';ids['person-search'].emit('input');
assert.equal(ids['search-results'].querySelector('button').textContent,'Hana Khan');
ids['person-search'].emit('keydown',{key:'Enter'});assert.equal(selected(),'Hana Khan');
ids['zoom-in'].click();assert.equal(ids['zoom-level'].textContent,'115%');
ids['zoom-reset'].click();assert.equal(ids['zoom-level'].textContent,'100%');
menu.click();assert.equal(menu.getAttribute('aria-expanded'),'true');
menu.click();assert.equal(menu.getAttribute('aria-expanded'),'false');
assert.equal(appLink.href,'/app');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
assert.match(read('config.js'),/appUrl:\s*'\/sign-in'/);
assert.ok(!read('index.html').includes('href="https://shajra.site/"'));
console.log('PASS: sample rendering, branch and whole tree, person navigation, search, zoom, menu and app URL.');
