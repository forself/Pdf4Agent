import {mountComponent,destroyWithin,setButtonLabel,t} from './bricks-ui.js';
import {checkTranslation} from './translation-quality.js';

const $=id=>document.getElementById('mt'+id);
const w=(key,params)=>t('trans.'+key,params);

export function reviewMarkup(btn){
  return `<section id="mtQualityPanel" aria-labelledby="mtCheckHeading" hidden>
    <div class="mt-row"><h3 id="mtCheckHeading" data-i18n="trans.checkTitle"></h3>${btn('closeIssues')}</div>
    <p id="mtScope"></p><small data-i18n="trans.checkExcluded"></small>
    <div id="mtIssueList"></div>${btn('moreIssues')}
  </section>`;
}

function element(tag,text){
  const el=document.createElement(tag);
  el.textContent=text;
  return el;
}

export function qualityReview(s,{command,zones,jump}){
  const panel=$('QualityPanel'),list=$('IssueList'),summary=$('IssueSummary');
  const batch=24,locations=new Map();
  let opened=false,report=null,issues=[],rendered=0,current=-1;
  const key=(page,index)=>page+':'+index;
  const here=(page,index)=>locations.get(key(page,index))||[];
  const label=issue=>w('qa_'+issue.code);
  const details=({from,to})=>from||to?(from||'—')+' → '+(to||'—'):'';
  function reset(){
    opened=false;report=null;issues=[];locations.clear();current=-1;
    panel.hidden=true;summary.replaceChildren();summary.hidden=true;
    destroyWithin(list);list.replaceChildren();rendered=0;
  }
  function more(){
    const end=Math.min(rendered+batch,issues.length);
    for(;rendered<end;rendered++){
      const issue=issues[rendered],{page,index,code}=issue;
      const location=w('regionPage',{i:page+1,j:index+1}),title=label(issue);
      const item=mountComponent('BasicButton',list,{type:'custom',variant:'plain',showIcon:false,customLabel:' '}).element;
      item.dataset.issue=code;item.dataset.page=page;item.dataset.index=index;
      item.setAttribute('aria-label',location+' · '+title+' '+details(issue));
      const excerpt=element('bdi',details(issue));
      excerpt.setAttribute('translate','no');excerpt.dataset.userContent='';
      item.replaceChildren(element('span',location),element('strong',title),excerpt);
    }
    command('moreIssues').hidden=rendered>=issues.length;
  }
  function refresh(locked,draft){
    const next=s.pdf.file.report;
    if(report!==next){
      report=next;current=-1;locations.clear();
      issues=checkTranslation(s.pages,report,{source:s.from,target:s.to});
      for(const issue of issues){
        const k=key(issue.page,issue.index);
        if(!locations.has(k))locations.set(k,[]);
        locations.get(k).push(issue);
      }
      const n=s.pages.reduce((sum,p)=>sum+p.blocks.filter(b=>!b.keep).length,0);
      $('Scope').textContent=n?(w('checkScope',{n})+(issues.length?'':' '+w('checkEmpty'))):w('checkBlank');
      destroyWithin(list);list.replaceChildren();rendered=0;
      setButtonLabel(command('quality'),'trans.issueCount',{n:issues.length});
    }
    const trigger=command('quality');
    trigger.setAttribute('aria-controls','mtQualityPanel');
    trigger.classList.toggle('has-issues',issues.length>0);
    if(locked)opened=false;
    trigger.hidden=locked;
    panel.hidden=!opened;
    trigger.setAttribute('aria-expanded',String(opened));
    if(opened&&!rendered)more();
    if(current!==s.pdf.index){
      current=s.pdf.index;
      for(const zone of zones.children){
        const found=here(current,+zone.dataset.zone);
        zone.classList.toggle('mt-flag',found.length>0);
        if(found.length)zone.setAttribute('aria-label',w('regionPage',{i:current+1,j:+zone.dataset.zone+1})+' · '+found.map(label).join(', '));
      }
    }
    summary.replaceChildren();
    const local=draft?here(current,draft.index):[];
    summary.hidden=!local.length;
    if(local.length){
      summary.append(element('strong',w('qaHere')));
      for(const item of local){
        const row=element('div',label(item));
        row.dataset.check=item.code;
        if(details(item)){
          const excerpt=element('bdi',details(item));
          excerpt.setAttribute('translate','no');excerpt.dataset.userContent='';
          row.append(' · ',excerpt);
        }
        if(draft.issue===item.code)summary.firstElementChild.after(row);
        else summary.append(row);
      }
    }
  }
  function show(value){
    opened=value;
    panel.hidden=!opened;
    command('quality').setAttribute('aria-expanded',String(opened));
    if(opened){
      if(!rendered)more();
      panel.scrollIntoView({block:'nearest'});
    }
  }
  list.addEventListener('click',e=>{
    const row=e.target.closest('[data-issue]');
    if(!row||s.controller||!opened)return;
    const {page,index}=row.dataset;
    jump(+page,+index,row.dataset.issue);
  });
  function action(k){
    if(k==='quality')show(!opened);
    else if(k==='closeIssues')show(false);
    else if(k==='moreIssues'){
      const n=rendered;
      more();list.children[n]?.focus();
    }else return false;
    return true;
  }
  function escape(){
    if(!opened)return false;
    show(false);command('quality').focus();return true;
  }
  return {action,refresh,reset,escape};
}
