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

// An UPDATE table grant exposes every column, including identities/lease/fence.
// Even on a job-scoped RLS row, only these mutation columns are legitimate.
// Compare the effective per-column UPDATE set from PostgreSQL's own catalog
// with an exact fixed allowlist. Adding a new table column stays safe by
// default; a new UPDATE grant or inherited privilege causes admission denial.
const UPDATE_COLUMNS=Object.freeze({
 failure:Object.freeze({
  batch_jobs:Object.freeze(['checkpoint','evidence','status','updated_at']),
  bridge_jobs:Object.freeze(['result_summary','status','updated_at'])
 }),
 ack:Object.freeze({
  bridge_jobs:Object.freeze(['callback_received_at','result_verified_at',
    'status','updated_at'])
 })
});
export function b00106RequiredWriterColumnAuditFields(kind){
 if(!UPDATE_COLUMNS[kind])
  throw Error('B00106_POSTNATIVE_WRITER_UPDATE_UNRECOGNIZED_ROLE');
 return Object.freeze(Object.keys(UPDATE_COLUMNS[kind]).map(
  alias=>alias+'_update_columns_exact'));
}
export function b00106RequiredWriterColumnAuditSQL(kind){
 const map=UPDATE_COLUMNS[kind];
 if(!map)throw Error('B00106_POSTNATIVE_WRITER_UPDATE_UNRECOGNIZED_ROLE');
 return ', '+Object.entries(map).map(([alias,expected])=>{
  const table=TABLES.find(t=>t.alias===alias);
  if(!table)throw Error('B00106_POSTNATIVE_WRITER_UPDATE_UNKNOWN_TABLE');
  const expectedSql=expected.map(x=>"'"+x+"'").join(',');
  return "(SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname::text) "+
   "FILTER (WHERE has_column_privilege(current_user,a.attrelid,a.attnum,'UPDATE')),"+
   "ARRAY[]::text[]) = ARRAY["+expectedSql+"]::text[] "+
   "FROM pg_catalog.pg_attribute a "+
   "WHERE a.attrelid='"+table.name+"'::regclass "+
   "AND a.attnum>0 AND NOT a.attisdropped) AS "+
   alias+"_update_columns_exact";
 }).join(',')+' ';
}
export function b00106WriterHasExactUpdateColumns(role,kind){
 return role!==null&&typeof role==='object'&&
  b00106RequiredWriterColumnAuditFields(kind).every(x=>role[x]===true);
}
