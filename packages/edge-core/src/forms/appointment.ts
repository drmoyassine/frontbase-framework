import { z } from 'zod';

const minute = 60_000;
const day = 24 * 60 * minute;
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const endClock = z.union([clock, z.literal('24:00')]);
const label = z.string().trim().min(1).max(80);
const interval = z.object({ start: clock, end: endClock }).strict();
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const windows = z.array(interval).max(8).refine(items => {
    const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start));
    return sorted.every((item, index) => item.start < item.end && (index === 0 || sorted[index - 1]!.end <= item.start));
}, 'Hours must be in order and cannot overlap.');

export function isAppointmentZone(value: string): boolean {
    try { new Intl.DateTimeFormat('en', {timeZone:value}); return /^(?:UTC|[A-Za-z_+-]+\/[A-Za-z0-9_+/-]+)$/.test(value); }
    catch { return false; }
}

export const appointmentScheduleSchema = z.object({
    resource: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/),
    timeZone: z.string().max(80).refine(isAppointmentZone, 'Enter an IANA time zone.'),
    duration: z.number().int().min(5).max(480),
    interval: z.number().int().min(5).max(480),
    before: z.number().int().min(0).max(120),
    after: z.number().int().min(0).max(120),
    notice: z.number().int().min(0).max(43_200),
    horizon: z.number().int().min(1).max(180),
    paused: z.boolean(),
    weekly: z.array(windows).length(7),
    overrides: z.array(z.object({ from: z.string().date(), to: z.string().date(), hours: windows }).strict()).max(48)
        .refine(items => {
            const sorted = [...items].sort((a,b) => a.from.localeCompare(b.from));
            return sorted.every((item,index) => item.from <= item.to && (index === 0 || sorted[index - 1]!.to < item.from));
        }, 'Date override ranges cannot overlap.'),
    chooseDate: label.optional(),
    chooseTime: label.optional(),
    timeZoneLabel: label.optional(),
}).strict();

export type AppointmentSchedule = z.infer<typeof appointmentScheduleSchema>;
export type AppointmentRange = {start: number; end: number};
export type AppointmentSlot = AppointmentRange & {busyStart: number; busyEnd: number};

export function defaultAppointmentSchedule(): AppointmentSchedule {
    return {
        resource:'consultations', timeZone:'UTC', duration:30, interval:30, before:0, after:0, notice:60, horizon:30, paused:false,
        weekly:Array.from({length:7},() => []), overrides:[],
    };
}

function calendarClock(timeZone: string) {
    const format = new Intl.DateTimeFormat('en-GB', {
        timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit',
        hourCycle:'h23', calendar:'gregory', numberingSystem:'latn',
    });
    return (timestamp: number) => {
        const parts = format.formatToParts(timestamp);
        const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value);
        return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
    };
}

/** Enumerate offered appointment instants from the resource's local schedule. */
export function appointmentSlots(schedule: AppointmentSchedule, range: AppointmentRange, now: number, busy: readonly AppointmentRange[] = []): AppointmentSlot[] {
    const first = Math.max(range.start, now + schedule.notice * minute);
    const last = Math.min(range.end, now + schedule.horizon * day);
    if (schedule.paused || !Number.isFinite(first + last) || first >= last || range.end - range.start > 43 * day) return [];
    const localClock = calendarClock(schedule.timeZone);
    const startDay = Math.floor(localClock(first) / day) * day;
    const endDay = Math.floor(localClock(last - 1) / day) * day;
    const result: AppointmentSlot[] = [];
    for (let date = startDay; date <= endDay; date += day) {
        const key = new Date(date).toISOString().slice(0,10);
        const hours = schedule.overrides.find(item => item.from <= key && item.to >= key)?.hours ?? schedule.weekly[new Date(date).getUTCDay()]!;
        if (!hours.length) continue;
        const samples = [date - day, date, date + day, date + 2 * day];
        const offsets = [...new Set(samples.map(sample => localClock(sample) - sample))];
        for (const window of hours) {
            const opens = minutes(window.start);
            const closes = minutes(window.end);
            for (let time = opens; time + schedule.duration + schedule.after <= closes; time += schedule.interval) {
                if (time - schedule.before < opens) continue;
                const local = date + time * minute;
                for (const offset of offsets) {
                    const start = local - offset;
                    if (start < first || start >= last) continue;
                    const end = start + schedule.duration * minute;
                    const busyStart = start - schedule.before * minute;
                    const busyEnd = end + schedule.after * minute;
                    if (offsets.length > 1 && (localClock(start) !== local || localClock(busyStart) < date + opens * minute ||
                        localClock(busyEnd) > date + closes * minute)) continue;
                    if (!busy.some(item => item.start < busyEnd && item.end > busyStart)) result.push({ start, end, busyStart, busyEnd });
                }
            }
        }
    }
    return result.sort((a,b) => a.start - b.start);
}
