// Parse only inside inert template content. Rebuild a small formatting vocabulary;
// never copy attributes, URLs, styles, forms, SVG or embedded content.
const tags=new Set(['P','BR','DIV','SPAN','B','STRONG','I','EM','U','S','BLOCKQUOTE','PRE','CODE','UL','OL','LI','TABLE','THEAD','TBODY','TFOOT','TR','TD','TH','H1','H2','H3','H4','HR']);
const drop=new Set(['SCRIPT','STYLE','TEMPLATE','SVG','MATH','IFRAME','OBJECT','EMBED','FORM','INPUT','BUTTON','TEXTAREA','SELECT','LINK','META','BASE','IMG','VIDEO','AUDIO','SOURCE']);
export function safeMailDocument(html,document){
 if(typeof html!=='string'||html.length>100000)throw Error('html_limit');
 const template=document.createElement('template');template.innerHTML=html;
 const output=document.createElement('div');let nodes=0;
 function copy(source,target,depth){
  if(depth>40||++nodes>10000)throw Error('html_complexity');
  if(source.nodeType===3){target.append(document.createTextNode(source.textContent));return;}
  if(source.nodeType!==1||drop.has(source.tagName))return;
  const next=tags.has(source.tagName)?document.createElement(source.tagName.toLowerCase()):target;
  if(next!==target)target.append(next);
  for(const child of source.childNodes)copy(child,next,depth+1);
 }
 for(const child of template.content.childNodes)copy(child,output,0);
 return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; form-action &apos;none&apos;; base-uri &apos;none&apos;"><meta name="referrer" content="no-referrer"></head><body dir="auto">'+output.innerHTML+'</body></html>';
}
export function mailFrame(html,document,title){
 const frame=document.createElement('iframe');frame.setAttribute('sandbox','');frame.referrerPolicy='no-referrer';frame.title=title;frame.className='mail-html';frame.srcdoc=safeMailDocument(html,document);return frame;
}
