import type {DbRunner} from '@frontbase/edge-infra';
import type {AppointmentSchedule,AppointmentSlot} from '@frontbase/edge-core';

type Statement={sql:string;params:unknown[]};

export function canBookAppointments(db:DbRunner):boolean {
    return Boolean(db.atomicWrite || db.transaction);
}

const lock = (owner:string,resource:string):Statement=>({
    // The upsert takes the same row lock for every form sharing this resource.
    sql:`INSERT INTO appointment_resources(tenant_slug,resource_key) VALUES (?,?)
        ON CONFLICT(tenant_slug,resource_key) DO UPDATE SET resource_key=excluded.resource_key`,
    params:[owner,resource],
});

async function write(db:DbRunner, statements:Statement[]) {
    if(db.atomicWrite) return db.atomicWrite(statements);
    if(db.transaction) return db.transaction(async tx=>{
        for(const statement of statements)await tx.exec(statement.sql,statement.params);
    });
    throw Error('appointment_atomic_write_unavailable');
}

export async function appointmentConflicts(db:DbRunner,owner:string,resource:string,start:number,end:number) {
    const rows=await db.query(`SELECT busy_start,busy_end FROM appointments WHERE tenant_slug=? AND resource_key=?
        AND status IN ('confirmed','blocked') AND busy_start<? AND busy_end>?`, [owner,resource,end,start]);
    return rows.map(row=>({start:Number(row.busy_start),end:Number(row.busy_end)}));
}

export async function bookAppointment(db:DbRunner, input:{
    owner:string; id:string; formId:string; schedule:AppointmentSchedule; slot:AppointmentSlot; zone:string;
    digest:string; encrypted:string; status:string; at:string; expires:string;
}):Promise<'booked'|'slot_unavailable'|'submission_changed'> {
    const {owner,id,formId,schedule,slot,zone,digest,encrypted,status,at,expires}=input;
    await write(db,[
        lock(owner,schedule.resource),
        {
            sql:`INSERT INTO appointments(tenant_slug,id,resource_key,starts_at,ends_at,busy_start,busy_end,
                    schedule_zone,visitor_zone,status,payload_hash,encrypted_payload,created_at)
                SELECT ?,?,?,?,?,?,?,?,?, 'confirmed',?,?,?
                WHERE NOT EXISTS (SELECT 1 FROM appointments WHERE tenant_slug=? AND resource_key=?
                    AND status IN ('confirmed','blocked') AND busy_start<? AND busy_end>?)
                ON CONFLICT(tenant_slug,id) DO NOTHING`,
            params:[owner,id,schedule.resource,slot.start,slot.end,slot.busyStart,slot.busyEnd,schedule.timeZone,zone,digest,encrypted,at,
                owner,schedule.resource,slot.busyEnd,slot.busyStart],
        },{
            sql:`INSERT INTO public_inquiries(tenant_slug,id,form_id,payload_hash,encrypted_payload,workflow_status,created_at,expires_at)
                SELECT ?,?,?,?,?,?,?,? FROM appointments WHERE tenant_slug=? AND id=? AND payload_hash=?
                ON CONFLICT(tenant_slug,id) DO NOTHING`,
            params:[owner,id,formId,digest,encrypted,status,at,expires,owner,id,digest],
        },
    ]);
    const [result]=await db.query('SELECT payload_hash FROM appointments WHERE tenant_slug=? AND id=?',[owner,id]);
    if(!result)return 'slot_unavailable';
    return result.payload_hash===digest?'booked':'submission_changed';
}

export async function blockAppointment(db:DbRunner,owner:string,resource:string,slot:{start:number;end:number}, at:string) {
    const id=crypto.randomUUID();
    await write(db,[lock(owner,resource),{
        sql:`INSERT INTO appointments(tenant_slug,id,resource_key,starts_at,ends_at,busy_start,busy_end,
            schedule_zone,visitor_zone,status,payload_hash,encrypted_payload,created_at)
            SELECT ?,?,?,?,?,?,?, 'UTC','UTC','blocked','','',?
            WHERE NOT EXISTS (SELECT 1 FROM appointments WHERE tenant_slug=? AND resource_key=?
                AND status IN ('confirmed','blocked') AND busy_start<? AND busy_end>?)`,
        params:[owner,id,resource,slot.start,slot.end,slot.start,slot.end,at,owner,resource,slot.end,slot.start],
    }]);
    const [row]=await db.query('SELECT id FROM appointments WHERE tenant_slug=? AND id=?',[owner,id]);
    return row? id : undefined;
}

export async function cancelAppointment(db:DbRunner,owner:string,id:string) {
    const [row]=await db.query('SELECT resource_key FROM appointments WHERE tenant_slug=? AND id=?',[owner,id]);
    if(!row)return false;
    await write(db,[lock(owner,String(row.resource_key)),{
        sql:"UPDATE appointments SET status='cancelled' WHERE tenant_slug=? AND id=? AND status IN ('blocked','confirmed')",
        params:[owner,id],
    }]);
    return true;
}

export async function moveAppointment(db:DbRunner,owner:string,id:string,start:number,expectedStart:number) {
    const [row]=await db.query(`SELECT resource_key,starts_at,ends_at,busy_start,busy_end,status
        FROM appointments WHERE tenant_slug=? AND id=?`,[owner,id]);
    if(!row || row.status!=='confirmed')return 'missing';
    if(Number(row.starts_at)!==expectedStart)return 'changed';
    const resource=String(row.resource_key);
    const delta=start-expectedStart;
    const busyStart=Number(row.busy_start)+delta,busyEnd=Number(row.busy_end)+delta;
    await write(db,[lock(owner,resource),{
        sql:`UPDATE appointments SET starts_at=?,ends_at=?,busy_start=?,busy_end=?
            WHERE tenant_slug=? AND id=? AND status='confirmed' AND starts_at=?
            AND NOT EXISTS (SELECT 1 FROM appointments WHERE tenant_slug=? AND resource_key=? AND id<>?
                AND status IN ('confirmed','blocked') AND busy_start<? AND busy_end>?)`,
        params:[start,Number(row.ends_at)+delta,busyStart,busyEnd,owner,id,expectedStart,owner,resource,id,busyEnd,busyStart],
    }]);
    const [updated]=await db.query('SELECT starts_at,status FROM appointments WHERE tenant_slug=? AND id=?',[owner,id]);
    return Number(updated?.starts_at)===start&&updated?.status==='confirmed'?'moved':'conflict';
}
