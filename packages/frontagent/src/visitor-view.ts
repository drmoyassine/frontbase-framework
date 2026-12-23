import {suppliedView, type DisplayRows} from '@frontbase/agent/control-plane';

// Render only the current visitor's own rows. No assistant output or saved
// transcript is ever parsed here. Keep the accessible value beside each bar.
export function visitorDisplay(display:DisplayRows,title:string) {
    const region=document.createElement('div');
    region.style.cssText='overflow:auto;max-width:100%;overflow-wrap:anywhere';
    region.tabIndex=0;
    region.setAttribute('role','region');
    region.setAttribute('aria-label',title);
    if(display.kind==='Table'){
        const table=document.createElement('table');
        table.style.width='100%';
        table.setAttribute('aria-label',title);
        const heading=table.createTHead().insertRow();
        for(const label of display.headers){
            const th=document.createElement('th');
            th.scope='col';
            th.textContent=label;
            heading.append(th);
        }
        const body=table.createTBody();
        for(const cells of display.rows){
            const row=body.insertRow();
            for(const text of cells)row.insertCell().textContent=text;
        }
        region.append(table);
    }else{
        const list=document.createElement('ul');
        for(const bar of display.bars){
            const item=document.createElement('li');
            item.textContent=bar.label+' · '+bar.value+' ';
            const meter=document.createElement('meter');
            meter.max=display.maximum;
            meter.value=Number(bar.value);
            meter.setAttribute('aria-hidden','true');
            item.append(meter);
            list.append(item);
        }
        region.append(list);
    }
    return region;
}

export function visitorView(profileId:string|null|undefined,views:unknown,question:string){
    return profileId && views===true ? suppliedView(question) : undefined;
}
