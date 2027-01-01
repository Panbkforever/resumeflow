import React,{useEffect,useRef} from 'react';
import {X,FileText,ArrowUpRight,LoaderCircle} from 'lucide-react';
export function Logo({small=false}:{small?:boolean}){return <div className={`brand ${small?'brand-small':''}`}><span className="brand-symbol"><svg viewBox="0 0 28 28" fill="none"><path d="M6 22V7h16M6 14h13M14 7v15" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round"/><path d="m18 20 3 3 4-6" stroke="#cdeb9d" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg></span><span>简历随行<small>RESUME FLOW</small></span></div>}
export function Modal({title,subtitle,children,onClose,wide=false}:{title:string;subtitle?:string;children:React.ReactNode;onClose:()=>void;wide?:boolean}){
  const ref=useRef<HTMLDivElement>(null);
  const closeRef=useRef(onClose);closeRef.current=onClose;
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    const root=ref.current!;root.focus();
    const handler=(event:KeyboardEvent)=>{
      const dialogs=document.querySelectorAll('[role="dialog"]');
      if(dialogs[dialogs.length-1]!==root)return;
      if(event.key==='Escape')closeRef.current();
      if(event.key==='Tab'){
        const items=[...root.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')];
        const first=items[0],last=items[items.length-1];
        if(event.shiftKey && (document.activeElement===first || document.activeElement===root)){event.preventDefault();last?.focus();}
        else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',handler);const overflow=document.body.style.overflow;document.body.style.overflow='hidden';
    return()=>{document.removeEventListener('keydown',handler);document.body.style.overflow=overflow;previous?.focus();};
  },[]);
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget && onClose()}><div className={`modal ${wide?'modal-wide':''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}><div className="modal-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-button" onClick={onClose} aria-label="关闭"><X size={20}/></button></div>{children}</div></div>;
}
export function Empty({title,description,action}:{title:string;description:string;action?:React.ReactNode}){return <div className="empty-state"><span className="empty-icon"><FileText size={27} strokeWidth={1.4}/></span><h3>{title}</h3><p>{description}</p>{action}</div>}
export function Spinner(){return <LoaderCircle size={16} className="spin"/>}
export function SectionTitle({title,description,action}:{title:string;description?:string;action?:React.ReactNode}){return <div className="section-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>}
export function TextLink({children,onClick}:{children:React.ReactNode;onClick:()=>void}){return <button className="text-button" onClick={onClick}>{children}<ArrowUpRight size={15}/></button>}
export const statusLabels:Record<string,string>={confirmed:'已确认',unconfirmed:'待确认',conflict:'有冲突',filled:'已填写',submitted:'已投递',interview:'面试中',rejected:'未通过',offer:'已获 Offer'};
export function Badge({status}:{status:string}){return <span className={`badge badge-${status}`}><i/>{statusLabels[status] || status}</span>}
