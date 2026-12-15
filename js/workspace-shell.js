// Navegación visual unificada para las interfaces existentes.
// Usa los controles originales: nunca sustituye los módulos de cálculo.
const byId=id=>document.getElementById(id);
const sidebar=byId('workspaceSidebar');
const menu=byId('workspaceMenu');
const scrim=byId('workspaceBackdrop');
const links=[...document.querySelectorAll('[data-workspace]')];
const label={
  home:'PANEL PRINCIPAL',
  sheets:'NESTING DE LÁMINAS',
  profiles:'NESTING DE PERFILES',
  filesPanel:'LÁMINAS / ARCHIVOS Y PIEZAS',
  sheetsPanel:'LÁMINAS / MATERIAL DISPONIBLE',
  resultPanel:'LÁMINAS / RESULTADOS',
  capPanel:'LÁMINAS / CAPACIDAD',
};
const closeMenu=()=>{
  document.body.classList.remove('ws-menu-open');
  scrim.hidden=true;
  menu.setAttribute('aria-expanded','false');
};
const openMenu=()=>{
  document.body.classList.add('ws-menu-open');
  scrim.hidden=false;
  menu.setAttribute('aria-expanded','true');
};
menu.addEventListener('click',()=>{
  document.body.classList.contains('ws-menu-open')?closeMenu():openMenu();
});
scrim.addEventListener('click',closeMenu);
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu();});
window.matchMedia('(min-width:801px)').addEventListener('change',e=>{
  if(e.matches)closeMenu();
});
function currentView(){
  if(!byId('profileApp').hidden)return 'profiles';
  if(!byId('sheetApp').hidden){
    const visible=[...document.querySelectorAll('#sheetApp .panel')]
      .find(panel=>!panel.hidden);
    return visible?.id||'sheets';
  }
  return 'home';
}
function refresh(){
  const active=currentView();
  byId('workspaceCrumb').textContent=label[active]||label.home;
  for(const link of links){
    const key=link.dataset.workspace;
    const selected=key===active ||
      (key==='sheets'&&active.endsWith('Panel'));
    link.classList.toggle('active',selected);
    if(selected)link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
}
function toView(key){
  if(key==='home'){
    if(!byId('profileApp').hidden)byId('profileHome').click();
    else if(byId('homeScreen').hidden)byId('goHome').click();
  }
  else if(key==='profiles')byId('openProfiles').click();
  else{
    // El módulo Perfiles gestiona su propia pantalla. Salir de ella
    // antes de usar la navegación original de Láminas evita dos vistas.
    if(!byId('profileApp').hidden)byId('profileHome').click();
    if(byId('sheetApp').hidden)byId('openSheets').click();
    if(key!=='sheets'){
      const control=document.querySelector('#sheetApp .nav button[data-panel="'+key+'"]');
      control?.click();
    }
  }
  closeMenu();refresh();
}
links.forEach(link=>link.addEventListener('click',()=>toView(link.dataset.workspace)));
for(const id of ['homeScreen','sheetApp','profileApp','filesPanel','sheetsPanel','resultPanel','capPanel']){
  const el=byId(id);
  if(el)new MutationObserver(refresh).observe(el,{attributes:true,attributeFilter:['hidden']});
}
refresh();
