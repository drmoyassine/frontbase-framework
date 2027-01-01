import React, { useState } from 'react';
import { siteMediaSchema, withHeroBanner, type SiteMedia, templateSettingsSchema, templateContrastIssues, type TemplateSettings } from '@frontbase/edge-core/directory/configuration';
import { FilePickerDialog } from '@/components/dashboard/FileBrowser/FilePickerDialog';
import { Button } from '@/components/ui/button';

export function TemplateSettingsEditor({value,onChange,scope='all',showPalette=true}:{value:TemplateSettings;onChange:(next:TemplateSettings)=>void;scope?:'all'|'appearance'|'hero';showPalette?:boolean}) {
    const [picker,setPicker]=useState<number|null>(null);
    const [video,setVideo]=useState<number|null>(null);
    const [banner,setBanner]=useState<SiteMedia['banner']>();
    React.useEffect(()=>{
        if(scope!=='hero')return;
        const controller=new AbortController();
        fetch('/api/project/',{credentials:'include',signal:controller.signal}).then(async r=>{
            if(!r.ok)return;
            const defaults=siteMediaSchema.safeParse((await r.json()).mediaDefaults);
            if(!controller.signal.aborted)setBanner(defaults.data?.banner);
        }).catch(()=>{/* Saved settings remain editable offline. */});
        return ()=>controller.abort();
    },[scope]);
    const effective=withHeroBanner(value.hero,banner);
    const inherited=effective!==value.hero;
    value={...value,hero:effective};
    const active=effective.mode==='none'?[]:effective.mode==='image'?effective.slides.slice(0,1):effective.slides;
    const hasVideo=active.some(s=>s.videoUrl);
    const split=hasVideo||effective.layout==='split';
    const fit=effective.fit??'cover';
    const valid=(slide:typeof effective.slides[number])=>siteMediaSchema.shape.banner.safeParse(slide).success;
    const input='block w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-foreground';
    const set=<K extends keyof TemplateSettings>(key:K,next:TemplateSettings[K])=>onChange({...value,[key]:next});
    const hero=(next:Partial<TemplateSettings['hero']>)=>set('hero',{...value.hero,...next});
    const patchSlide=(i:number,next:Partial<typeof effective.slides[number]>)=>hero({slides:effective.slides.map((s,n)=>n===i?{...s,...next}:s)});
    const append=(src:string)=>hero({mode:effective.slides.length?'slider':'image',layout:effective.layout??'split',slides:[...effective.slides,{src,alt:'',focalX:50,focalY:50}]});
    const numeric=(label:string,current:number,min:number,max:number,change:(n:number)=>void)=><label className="block text-sm">{label}<input className={input} aria-label={label} type="number" min={min} max={max} value={current} onChange={e=>change(Number(e.target.value))}/></label>;
    const text=(label:string,current:string,change:(s:string)=>void)=><label className="block text-sm">{label}<input className={input} aria-label={label} value={current} maxLength={1000} onChange={e=>change(e.target.value)}/></label>;
    return <div className="space-y-5">
        {scope!=='hero'&&<fieldset className="space-y-3"><legend className="font-medium">Appearance</legend>
            {showPalette ? <><label className="block text-sm">Preset<select className={input} aria-label="Template preset" value={value.preset} onChange={e=>set('preset',e.target.value as TemplateSettings['preset'])}><option value="navy">Neutral Navy</option><option value="charcoal">Neutral Charcoal</option></select></label>
            <p className="text-xs text-muted-foreground">Presets change public template defaults. Custom component styles take precedence; the admin theme is separate.</p>
            <Button type="button" variant="outline" disabled={!Object.keys(value.colors).length} onClick={()=>set('colors',{})}>Reset color overrides</Button></>
            : <a className="underline text-sm" href="/frontbase-admin/settings?tab=general#site-appearance">Edit the site palette</a>}
            <details><summary className="cursor-pointer text-sm">Advanced appearance</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">
                {showPalette && (['background','surface','text','muted','primary','border'] as const).map(key=><label key={key} className="block text-sm">{key}<input className={input} aria-label={`Template ${key} color`} placeholder="Preset default" value={value.colors[key]??''} maxLength={7} onChange={e=>{const next={...value.colors};if(e.target.value)next[key]=e.target.value;else delete next[key];set('colors',next);}}/></label>)}
                <label className="block text-sm">Font<select className={input} aria-label="Template font" value={value.font} onChange={e=>set('font',e.target.value as TemplateSettings['font'])}><option value="system">System sans serif</option><option value="serif">Serif</option></select></label>
                {numeric('Content width',value.width,900,1440,n=>set('width',n))}{numeric('Section spacing',value.spacing,24,88,n=>set('spacing',n))}{numeric('Card radius',value.radius,0,24,n=>set('radius',n))}
            </div></details>
        </fieldset>}
        {scope!=='appearance'&&<fieldset className="min-w-0 space-y-3"><legend className="font-medium">Hero media</legend>
            <div className="overflow-hidden rounded-xl border bg-muted/30">
                <div className="relative flex min-h-32 items-center gap-3 overflow-hidden bg-slate-900 p-4 text-white">
                    <div className="relative z-10 min-w-0 flex-1">
                        <strong className="line-clamp-3 text-base leading-tight">{effective.heading}</strong>
                        <p className="mt-1 line-clamp-3 text-xs text-white/80">{effective.introduction}</p>
                    </div>
                    {active[0]&&valid(active[0])&&<img alt="Hero preview" referrerPolicy="no-referrer" className={split?'aspect-[2/1] w-[48%] rounded-md':'absolute inset-0 h-full w-full opacity-30'} style={{objectFit:fit,objectPosition:active[0].focalX+'% '+active[0].focalY+'%'}} src={active[0].src}/>}
                </div>
                <div className="flex items-center justify-between px-3 py-2 text-xs text-muted-foreground"><span>{inherited?'Deployment default':'Layout preview'}</span><span>{active.length>1?active.length+' slides':active.length?hasVideo?'Video':'Image':'Text only'}</span></div>
            </div>
            {text('Hero heading',value.hero.heading,heading=>hero({heading}))}
            {text('Hero introduction',value.hero.introduction,introduction=>hero({introduction}))}
            <label className="block text-sm">Hero mode<select className={input} aria-label="Hero mode" value={value.hero.mode} onChange={e=>hero({mode:e.target.value as TemplateSettings['hero']['mode']})}><option value="none">Plain surface</option><option value="image">Single image or video</option><option value="slider">Slideshow</option></select></label>
            {effective.mode!=='none'&&<>
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Hero layout">
                    {(['split','background'] as const).map(layout=><button key={layout} type="button" disabled={hasVideo&&layout==='background'} aria-pressed={split===(layout==='split')} onClick={()=>hero({layout})}
                        className="rounded-lg border bg-background p-2 text-xs aria-pressed:border-primary aria-pressed:bg-primary/10 disabled:opacity-40">
                        <span aria-hidden className="relative mb-2 flex h-10 items-center overflow-hidden rounded bg-muted px-2">
                            <span className="relative z-10 h-1 w-1/3 rounded bg-foreground shadow-[0_6px_0_currentColor]"/>
                            <span className={'absolute inset-y-1 right-1 rounded bg-primary/30 '+(layout==='split'?'w-1/2':'left-1')}/>
                        </span>{layout==='split'?'Side by side':'Background'}
                    </button>)}
                </div>
                {hasVideo&&<p className="text-xs text-muted-foreground">Videos use the side-by-side layout to keep playback controls accessible.</p>}
                <label className="block text-sm">Image fit<select className={input} value={fit} onChange={e=>hero({fit:e.target.value as 'cover'|'contain'})}><option value="cover">Fill and crop</option><option value="contain">Show full image</option></select></label>
            </>}
            <div className="grid gap-3 sm:grid-cols-2">{numeric('Hero height',value.hero.height,240,560,height=>hero({height}))}{numeric('Mobile hero height',value.hero.mobileHeight,200,460,mobileHeight=>hero({mobileHeight}))}</div>
            {value.hero.slides.map((slide,i)=><div key={i} className="min-w-0 space-y-3 rounded-xl border p-3">
                <div className="flex items-center gap-3">
                    {valid(slide)&&<img className="h-10 w-16 rounded bg-muted object-contain" src={slide.src} alt="" referrerPolicy="no-referrer"/>}
                    <span className="text-sm font-medium">{slide.videoUrl?'Video':'Image'} {i+1}{i>=active.length?' - Hidden':''}</span>
                </div>
                {slide.videoUrl&&<p className="text-xs text-muted-foreground">The image is the video poster.</p>}
                {text(`Image ${i+1} URL`,slide.src,src=>hero({slides:value.hero.slides.map((s,n)=>n===i?{...s,src}:s)}))}
                <Button type="button" variant="outline" onClick={()=>setPicker(i)}>Choose from connected storage</Button>
                {text(`Video ${i+1} URL (optional)`,slide.videoUrl??'',url=>patchSlide(i,{videoUrl:url||undefined}))}
                <Button type="button" variant="outline" onClick={()=>setVideo(i)}>Choose video from storage</Button>
                <p className="text-xs text-muted-foreground">Public HTTPS MP4 or WebM. Plays on demand.</p>
                {text(`Image ${i+1} alt text`,slide.alt,alt=>hero({slides:value.hero.slides.map((s,n)=>n===i?{...s,alt}:s)}))}
                <div className="grid gap-3 sm:grid-cols-2">{numeric(`Image ${i+1} horizontal focal point`,slide.focalX,0,100,focalX=>hero({slides:value.hero.slides.map((s,n)=>n===i?{...s,focalX}:s)}))}{numeric(`Image ${i+1} vertical focal point`,slide.focalY,0,100,focalY=>hero({slides:value.hero.slides.map((s,n)=>n===i?{...s,focalY}:s)}))}</div>
                <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={!i} onClick={()=>{const slides=[...value.hero.slides];[slides[i-1],slides[i]]=[slides[i]!,slides[i-1]!];hero({slides});}}>Move up</Button><Button type="button" variant="outline" disabled={i===value.hero.slides.length-1} onClick={()=>{const slides=[...value.hero.slides];[slides[i],slides[i+1]]=[slides[i+1]!,slides[i]!];hero({slides});}}>Move down</Button><Button type="button" variant="ghost" onClick={()=>hero({layout:effective.layout??'background',slides:value.hero.slides.filter((_,n)=>n!==i)})}>Remove image</Button></div>
            </div>)}
            <Button type="button" variant="outline" disabled={value.hero.slides.length>=8} onClick={()=>setPicker(value.hero.slides.length)}>Add image from storage</Button>
            <Button type="button" variant="ghost" disabled={effective.slides.length>=8} onClick={()=>append('')}>Add by URL</Button>
            <p className="text-xs text-muted-foreground">Use up to eight images or videos. Adding a second slide enables the slideshow. Search stays in place.</p>
            {effective.mode==='slider'&&<>
            <label className="flex gap-2 text-sm"><input type="checkbox" checked={value.hero.controls} onChange={e=>hero({controls:e.target.checked})}/>Show slide controls</label>
            <label className="flex gap-2 text-sm"><input type="checkbox" checked={value.hero.autoplay} onChange={e=>hero({autoplay:e.target.checked})}/>Autoplay (includes pause; respects reduced motion)</label>
            {value.hero.autoplay&&numeric('Seconds per slide',value.hero.interval,5,30,interval=>hero({interval}))}
            </>}
        </fieldset>}
        {scope==='all'&&<fieldset className="space-y-3"><legend className="font-medium">Homepage sections</legend>
            {(['guidance','programs','articles','counselor'] as const).map(key=><label key={key} className="flex gap-2 text-sm"><input type="checkbox" checked={value.sections[key]} onChange={e=>set('sections',{...value.sections,[key]:e.target.checked})}/>{key}</label>)}
            <div className="grid gap-3 sm:grid-cols-2">{numeric('Program cards',value.programCount,1,12,n=>set('programCount',n))}{numeric('Guide cards',value.articleCount,1,12,n=>set('articleCount',n))}</div>
            {text('Programs heading',value.programHeading,v=>set('programHeading',v))}{text('Guides heading',value.articleHeading,v=>set('articleHeading',v))}{text('Counselor heading',value.counselorHeading,v=>set('counselorHeading',v))}{text('Counselor introduction',value.counselorCopy,v=>set('counselorCopy',v))}
            <p className="text-xs text-muted-foreground">Featured institutions are a separate later feature. Edit other page sections, links and custom styles in the builder.</p>
        </fieldset>}
        {!templateSettingsSchema.safeParse(value).success&&<p role="alert" className="text-sm text-destructive">Check colors, public image and video URLs, text lengths and numeric limits before saving.</p>}
        {templateSettingsSchema.safeParse(value).success&&templateContrastIssues(value).map(issue=><p role="alert" key={issue} className="text-sm text-destructive">{issue}</p>)}
        {picker!==null&&<FilePickerDialog open onOpenChange={open=>{if(!open)setPicker(null);}} fileFilter="image" requirePublicUrl title="Choose hero image" onSelect={url=>{if(picker===effective.slides.length)append(url);else patchSlide(picker,{src:url});setPicker(null);}}/>}
        {video!==null&&<FilePickerDialog open onOpenChange={open=>{if(!open)setVideo(null);}} fileFilter="all" requirePublicUrl title="Choose a public MP4 or WebM" onSelect={url=>{patchSlide(video,{videoUrl:url});setVideo(null);}}/>}
    </div>;
}
