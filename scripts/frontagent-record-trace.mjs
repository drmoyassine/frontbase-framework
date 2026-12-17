// Measurements for the disposable local Workspace Agent page only. Do not
// install instrumentation in a production bundle or copy prompts into the trace.
import {cpus,freemem} from 'node:os';

// Archived synthetic inputs preserve the exact order leading up to the 45 s
// turn. Recreate the same distinct decoys for both test profiles.
const rows = {
    maintenance:'9838 1137 6921 5856 2391 2791 2352 5284 7691 6457 2451 6149 5431 2384 8578 7392 6302 4018 7848 4150',
    dispatch:'5757 4321 9826 5856 8842 5303 2352 4501 7691 7415 9769 4055 5649 2384 7971 6171 9878 8636 1171 3977',
    projects:'6031 4517 3524 5856 8286 1453 2352 2640 7691 9156 6816 6759 6211 2384 9660 2872 7339 2067 4893 7215',
};
export function replayCodes(source,n) {
    const code=rows[source].split(' ')[n];
    const shifted=step=>String(1000+(Number(code)-1000+step)%9000);
    return [code,shifted(3067),shifted(5171)];
}

function observe() {
    const now=()=>performance.timeOrigin+performance.now();
    if(window===top){
        let active, last;
        window.startMeasurement=()=>{
            performance.clearResourceTimings();
            active={begin:now(),browserGap:0};
            last=active.begin;
        };
        document.addEventListener('click',()=>{if(active)active.click??=now()},true);
        const sample=()=>{
            if(!active)return;
            const t=now();
            active.browserGap=Math.max(active.browserGap,t-last-100);last=t;
        };
        setInterval(sample,100);
        new MutationObserver(()=>{
            if(!active?.click||active.dom)return;
            const nodes=document.querySelectorAll('.justify-start .whitespace-pre-wrap');
            if(nodes[nodes.length-1]?.textContent.trim())active.dom=now();
        }).observe(document,{subtree:true,childList:true,characterData:true});
        window.noteTiming=(t,timing)=>{
            if(!active?.click)return;
            active.firstChunk??=t;
            if(timing){
                const {cache_n,prompt_n,prompt_ms,predicted_n,predicted_ms}=timing;
                active.native={cache_n,prompt_n,prompt_ms,predicted_n,predicted_ms};
            }
        };
        window.finishMeasurement=()=>{
            sample();
            const {begin,click,dom,browserGap,firstChunk,native}=active;
            active=undefined;
            const reads=performance.getEntriesByType('resource')
                .filter(r=>new URL(r.name).pathname.endsWith('/linked-memory'))
                .map(r=>[Math.round(performance.timeOrigin+r.startTime-click),Math.round(r.duration)]);
            return {dispatch:Math.round(click-begin),reads,browserGap:Math.round(browserGap),
                firstChunk:firstChunk&&Math.round(firstChunk-click),native,dom:dom&&Math.round(dom-click)};
        };
    }
    // Observe the existing serialization boundary for wllama completion
    // chunks, including when the model lives in the same-origin device frame.
    const stringify=JSON.stringify;
    JSON.stringify=function(value,...args){
        const result=stringify.call(this,value,...args);
        if(value?.choices?.[0]?.delta || value?.timings?.prompt_n!=null){
            if(window===top || (document.referrer && location.origin===new URL(document.referrer).origin))
                top.noteTiming?.(now(),value.timings);
        }
        return result;
    };
}
function snapshot(){
    const totals={idle:0,all:0};
    for(const {times} of cpus()){
        totals.idle+=times.idle;
        totals.all+=Object.values(times).reduce((a,b)=>a+b,0);
    }
    return totals;
}
export async function traceBrowser(ctx) {
    await ctx.addInitScript(observe);
    return async tab=>{
        await tab.evaluate(()=>window.startMeasurement());
        const cpu=snapshot();
        let last=performance.now(),peakGap=0,low=freemem();
        const sample=()=>{
            const now=performance.now();
            peakGap=Math.max(peakGap,now-last-100);last=now;
            low=Math.min(low,freemem());
        };
        const guard=setInterval(sample,100);
        guard.unref();
        return async()=>{
            clearInterval(guard);sample();
            const end=snapshot();
            const usage=end.all>cpu.all?Math.round(100*(1-(end.idle-cpu.idle)/(end.all-cpu.all))):null;
            return {nodeGap:Math.round(peakGap),cpuBusy:usage,freeMiB:Math.floor(low/1048576),
                ...await tab.evaluate(()=>window.finishMeasurement())};
        };
    };
}
