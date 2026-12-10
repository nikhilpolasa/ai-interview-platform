import { useEffect, useId, useState } from 'react';

const roles=[
  'Backend Engineer','Frontend Engineer','Full Stack Engineer','Software Engineer',
  'Data Analyst','Data Engineer','Data Scientist','Machine Learning Engineer',
  'Engineering Manager','Platform Engineer','Product Manager','QA Engineer',
];

export function RolePicker({value,change,error}:{value:string;change:(value:string)=>void;error:string}){
  const id=useId();
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(-1);
  const term=value.trim().toLowerCase();
  const matches=roles.filter(role=>role.toLowerCase().includes(term)&&role.toLowerCase()!==term).slice(0,5);
  const expanded=open&&matches.length>0;
  useEffect(()=>{
    if(expanded&&active>=0)document.getElementById(id+'-role-'+active)?.scrollIntoView?.({block:'nearest'});
  },[active,expanded,id]);
  const optionId=(index:number)=>id+'-role-'+index;
  function select(role:string){change(role);setOpen(false);setActive(-1);}
  return <div className="role-picker">
    <label htmlFor={id}>Target role</label>
    <input id={id} name="role" type="text" role="combobox" value={value} placeholder="e.g. Backend Engineer"
      minLength={3} maxLength={120} required autoComplete="off" aria-autocomplete="list" aria-expanded={expanded}
      aria-invalid={!!error} aria-describedby={error?id+'-error':undefined}
      aria-controls={expanded?id+'-roles':undefined} aria-activedescendant={expanded&&active>=0?optionId(active):undefined}
      onChange={e=>{change(e.target.value);setOpen(true);setActive(-1);}}
      onClick={()=>setOpen(true)} onBlur={()=>{setOpen(false);setActive(-1);}}
      onKeyDown={e=>{
        if(e.key==='Escape'&&open){e.preventDefault();setOpen(false);setActive(-1);}
        if((e.key==='ArrowDown'||e.key==='ArrowUp')&&matches.length){
          e.preventDefault();setOpen(true);
          const delta=e.key==='ArrowDown'?1:-1;
          setActive(current=>current===-1?(delta===1?0:matches.length-1):(current+delta+matches.length)%matches.length);
        }
        if(e.key==='Enter'&&expanded){e.preventDefault();if(active>=0)select(matches[active]);else setOpen(false);}
      }}/>
    {expanded&&<ul id={id+'-roles'} role="listbox" aria-label="Suggested roles" className="role-options">
      {matches.map((role,index)=><li key={role} id={optionId(index)} role="option" aria-selected={active===index}
        onPointerDown={e=>e.preventDefault()} onClick={()=>select(role)}>{role}</li>)}
    </ul>}
    <span className="sr-only" role="status">{open?(matches.length?matches.length+' suggestions available':'Custom role title') : ''}</span>
    {error&&<p className="field-error" id={id+'-error'} role="alert">{error}</p>}
  </div>;
}
