// Small interface pieces shared by the workspace. Text is always set as text, never as HTML.
import {suggestContacts} from "./ux-logic.mjs";
const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const action=(label,cls,fn)=>{const b=make("button",cls,label);b.type="button";b.addEventListener("click",fn);return b;};
const meter=ms=>{const bar=make("progress","meter");bar.max=1;bar.value=1;const start=performance.now();const tick=()=>{bar.value=Math.max(0,1-(performance.now()-start)/ms);if(bar.value>0&&bar.isConnected)requestAnimationFrame(tick);};requestAnimationFrame(tick);return bar;};
export function undoBar(message,undoLabel,ms,onUndo){
  let stack=document.querySelector("#undo-stack");if(!stack){stack=make("div","undo-stack");stack.id="undo-stack";document.body.append(stack);}
  const bar=make("div","undo-bar");bar.setAttribute("role","status");
  bar.append(make("span","",message),action(undoLabel,"undo-action",onUndo),meter(ms));stack.append(bar);return bar;
}
export function countdown(slot,label,undoLabel,ms,done){
  const box=make("div","hold"),text=make("strong"),started=Date.now();let finished=false;
  const paint=()=>{text.textContent=label+" "+Math.max(1,Math.ceil((ms-(Date.now()-started))/1000))+"…";};
  const finish=result=>{if(finished)return;finished=true;clearTimeout(timer);clearInterval(clock);box.remove();done(result);};
  const timer=setTimeout(()=>finish(true),ms),clock=setInterval(paint,250);paint();
  const undo=action(undoLabel,"undo-action",()=>finish(false));
  box.setAttribute("role","status");box.append(text,undo,meter(ms));slot.replaceChildren(box);undo.focus();
  return {undo:()=>finish(false),cancel:()=>finish(false)};
}
export function askInline(slot,message,yesLabel,noLabel,danger=false){
  slot.pending?.(false);
  return new Promise(resolve=>{
    const box=make("div","ask"),row=make("div","inline");
    const finish=value=>{if(slot.pending!==finish)return;slot.pending=null;box.remove();resolve(value);};
    slot.pending=finish;
    const no=action(noLabel,"",()=>finish(false));
    row.append(action(yesLabel,danger?"danger":"primary",()=>finish(true)),no);
    box.setAttribute("role","alertdialog");box.setAttribute("aria-label",message);box.append(make("strong","",message),row);
    slot.replaceChildren(box);box.scrollIntoView({block:"nearest"});no.focus();
  });
}
let listId=0;
export function recipientSuggest(input,source){
  const list=make("div","suggest");list.id="suggest-"+(++listId);list.setAttribute("role","listbox");list.hidden=true;
  (input.closest("label")??input).after(list);input.autocomplete="off";input.setAttribute("role","combobox");input.setAttribute("aria-controls",list.id);input.setAttribute("aria-expanded","false");
  let matches=[],active=0;
  const close=()=>{matches=[];list.hidden=true;list.replaceChildren();input.setAttribute("aria-expanded","false");input.removeAttribute("aria-activedescendant");};
  const mark=()=>{[...list.children].forEach((n,i)=>n.setAttribute("aria-selected",String(i===active)));input.setAttribute("aria-activedescendant",list.id+"-"+active);};
  const pick=contact=>{const head=input.value.replace(/[^,;]*$/,"");input.value=(head?head.trimEnd()+" ":"")+contact.address+", ";close();input.focus();};
  input.addEventListener("input",()=>{
    matches=suggestContacts(source(),input.value.split(/[,;]/).at(-1),input.value);active=0;if(!matches.length)return close();
    list.replaceChildren(...matches.map((c,i)=>{const row=make("div","suggestion");row.id=list.id+"-"+i;row.setAttribute("role","option");row.append(make("strong","",c.name||c.address));if(c.name)row.append(make("small","",c.address));row.addEventListener("pointerdown",e=>{e.preventDefault();pick(c);});row.addEventListener("click",e=>e.preventDefault());return row;}));
    list.hidden=false;input.setAttribute("aria-expanded","true");mark();
  });
  input.addEventListener("keydown",e=>{
    if(!matches.length)return;
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();active=(active+(e.key==="ArrowDown"?1:matches.length-1))%matches.length;mark();}
    else if(e.key==="Enter"||e.key==="Tab"){if(e.key==="Enter")e.preventDefault();pick(matches[active]);}
    else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close();}
  });
  input.addEventListener("blur",close);
}
