import type { Files } from './fixtures';

export function largeFixtures(today:string):Files {
  const files:Files={};
  for(let i=0;i<5000;i++) {
    const n=String(i+1).padStart(4,'0');
    files['MI/노트/LL84-'+n[0]+'/LL84-'+n+'.md']=
      '---\nmi_type: "note"\nmi_id: "N-9'+n+'"\n---\nLL84 '+n+'\nSynthetic note';
  }
  for(let i=0;i<3000;i++) {
    const id='T-'+(6000+i);
    files['MI/이슈/'+id+'.md']='---\nmi_type: "issue"\nmi_id: "'+id+'"\ntitle: "LL84 '+id+
      '"\nlevel: "issue"\nstatus: "todo"\npriority: "normal"\ncreated: "2026-01-01T00:00:00+09:00"\nupdated: "2026-01-01T00:00:00+09:00"\n---\nLL84 issue';
  }
  for(let i=1;i<=400;i++) {
    const date=new Date(Date.parse(today)-i*86400000).toISOString().slice(0,10);
    files['MI/일지/'+date.slice(0,4)+'/'+date+'.md']='---\nmi_type: "journal"\nmi_id: "jr/'+date+'"\n---\nLL84 '+date;
  }
  return files;
}
