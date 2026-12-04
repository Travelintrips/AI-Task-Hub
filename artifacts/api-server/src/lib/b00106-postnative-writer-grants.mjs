// CST-DEV B001-06 writer custody: extra denied PostgreSQL privileges.
// Both dedicated writer roles are NOT YET provisioned in the live database.
// Guard against column-only DML, maintenance/trigger/reference grants, and
// memberships that might indirectly grant extra powers. Source-only.
const TABLES=Object.freeze([
  Object.freeze({name:'public.autonomous_batches',alias:'batches'}),
  Object.freeze({name:'public.autonomous_batch_jobs',alias:'batch_jobs'}),
  Object.freeze({name:'ai_task_bridge.jobs',alias:'bridge_jobs'}),
  Object.freeze({name:'ai_task_bridge.job_events',alias:'events'})
]);
const MUTATIONS=Object.freeze(['INSERT','UPDATE','DELETE','TRUNCATE',
  'REFERENCES','TRIGGER','MAINTAIN']);
const COLUMN_MUTATIONS=Object.freeze(['INSERT','UPDATE','REFERENCES']);
const ALLOWED=Object.freeze({
  failure:Object.freeze({
    batches:['SELECT'],batch_jobs:['SELECT','UPDATE'],
    bridge_jobs:['SELECT','UPDATE'],events:['SELECT','INSERT']
  }),
  ack:Object.freeze({
    batches:['SELECT'],batch_jobs:['SELECT'],
    bridge_jobs:['SELECT','UPDATE'],events:['SELECT','INSERT']
  })
});
function spec(kind){
 const s=ALLOWED[kind];
 if(!s)throw Error('B00106_POSTNATIVE_WRITER_GRANTS_UNRECOGNIZED_ROLE');
 return s;
}
function columns(kind){
 const allowed=spec(kind),arr=[];
 for(const t of TABLES){
  for(const p of MUTATIONS){
   if(!allowed[t.alias].includes(p))
    arr.push(Object.freeze({
     alias:t.alias+'_'+p.toLowerCase(),
     sql:"has_table_privilege(current_user,'"+t.name+"','"+p+"')"
    }));
  }
  for(const p of COLUMN_MUTATIONS){
   if(!allowed[t.alias].includes(p))
    arr.push(Object.freeze({
     alias:t.alias+'_column_'+p.toLowerCase(),
     sql:"has_any_column_privilege(current_user,'"+t.name+"','"+p+"')"
    }));
  }
 }
 return arr;
}
export function b00106ForbiddenWriterGrantFields(kind){
 return Object.freeze(['has_role_membership',...columns(kind).map(c=>c.alias)]);
}
export function b00106ForbiddenWriterGrantSQL(kind){
 return ', EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members am '+
   'WHERE am.member=r.oid) AS has_role_membership,'+
   columns(kind).map(c=>c.sql+' AS '+c.alias).join(',')+' ';
}
export function b00106WriterHasNoExcessGrants(role,kind){
 return role!==null&&typeof role==='object'&&
   b00106ForbiddenWriterGrantFields(kind).every(name=>role[name]===false);
}
