import { homepageSearchLabels, homepageHeroLabels } from '../../localization/surfaces.js';
import { formatLocalePattern } from '../../localization/patterns.js';
import { z } from 'zod';
import { defaultBookingPageWidth, templateSettingsSchema, withHeroBanner, siteMediaSchema } from '../../directory/template-settings.js';
import { directoryBrowsingStateSchema } from '../../directory/browsing.js';
import { escapeHtml } from './lib/utils.js';

export function renderTemplateSearch(value:unknown):string {
    const state=z.object({path:directoryBrowsingStateSchema.items[0].shape.path,collection:z.enum(['institution','program']),previewHash:z.string().regex(/^[a-f0-9]{64}$/).optional(),labels:z.record(z.string().max(12000)).optional()}).strict().parse(value);
    const labels={...homepageSearchLabels,...state.labels};
    const hidden=state.previewHash?`<input type="hidden" name="hash" value="${state.previewHash}"><input type="hidden" name="path" value="${escapeHtml(state.path)}">`:'';
    return `<form method="get" action="${state.previewHash?'/api/project/site-configuration/publication/render/':escapeHtml(state.path)}" role="search" aria-label="${escapeHtml(labels.region)}" class="fb-template-search">${hidden}
        <label>${escapeHtml(labels.collection)}<select name="type" aria-label="${escapeHtml(labels.collectionAria)}"><option value="program"${state.collection==='program'?' selected':''}>${escapeHtml(labels.programs)}</option><option value="institution"${state.collection==='institution'?' selected':''}>${escapeHtml(labels.institutions)}</option></select></label>
        <label>${escapeHtml(labels.question)}<input type="search" name="q" maxlength="100" placeholder="${escapeHtml(labels.placeholder)}" aria-label="${escapeHtml(labels.searchAria)}"></label>
        <button type="submit">${escapeHtml(labels.submit)}</button></form>
        <style>.fb-template-search{display:flex;flex-wrap:wrap;gap:16px;align-items:end}.fb-template-search label{display:flex;flex-direction:column;gap:8px;flex:1 1 240px;min-width:0;font-size:.875rem;font-weight:600}.fb-template-search label:first-child{flex:0 1 200px}.fb-template-search select,.fb-template-search input{width:100%;min-width:0;box-sizing:border-box;border:1px solid hsl(var(--border));border-radius:8px;background:hsl(var(--background));color:hsl(var(--foreground));padding:13px 14px;font:inherit}.fb-template-search button{background:var(--fb-template-primary,#122d50);color:#fff;padding:14px 28px;border:0;border-radius:8px;cursor:pointer;font:inherit;font-weight:600;min-height:48px}.fb-template-search :focus-visible{outline:3px solid #3b82f6;outline-offset:3px}@media(max-width:560px){.fb-template-search label:first-child{flex:1 1 100%}.fb-template-search button{width:100%}}</style>`;
}

export function renderTemplateHero(value:unknown,banner?:unknown):string {
    const [state]=z.tuple([z.object({settings:templateSettingsSchema.shape.hero,palette:z.record(z.string().regex(/^#[a-fA-F0-9]{6}$/)),destination:z.string().max(200),labels:z.record(z.string().max(12000)).optional()}).strict()]).parse(value);
    const labels={...homepageHeroLabels,...state.labels};
    const s=withHeroBanner(state.settings,banner ? siteMediaSchema.shape.banner.safeParse(banner).data : undefined), slides=s.mode==='none'?[]:s.mode==='image'?s.slides.slice(0,1):s.slides;
    const title=s.heading.replaceAll('{destination}',state.destination), controls=slides.length>1 && (s.controls||s.autoplay||slides.some(item=>item.videoUrl));
    const split=slides.length>0 && (s.layout==='split'||slides.some(item=>item.videoUrl));
    const media=slides.map((slide,i)=>{
        const attrs='data-hero-slide '+(i?'hidden ':'')+'style="object-position:'+slide.focalX+'% '+slide.focalY+'%"';
        const src=escapeHtml(slide.src),alt=escapeHtml(slide.alt);
        if(slide.videoUrl)return `<video ${attrs} controls playsinline preload="none" poster="${src}" src="${escapeHtml(slide.videoUrl)}" aria-label="${alt||escapeHtml(labels.region)}"></video>`;
        return `<img ${attrs} src="${src}" alt="${alt}" width="1600" height="700" ${i?'loading="lazy"':'fetchpriority="high"'}>`;
    }).join('');
    return `<section class="fb-template-hero" aria-label="${escapeHtml(labels.region)}" data-fb-hero ${split?'data-split':''} ${s.fit==='contain'?'data-contain':''} data-hero-interval="${s.autoplay&&controls?s.interval:0}" style="background:${state.palette.primary};--hero-height:${s.height}px;--hero-mobile-height:${s.mobileHeight}px">
        <div class="fb-template-hero-frame"><div class="fb-template-hero-images">${media}</div>
        <div class="fb-template-hero-copy"><p style="letter-spacing:.15em;text-transform:uppercase;font-size:.8rem;margin:0 0 14px">${escapeHtml(labels.eyebrow)}</p><h1>${escapeHtml(title)}</h1><p>${escapeHtml(s.introduction)}</p></div>
        ${controls?`<div class="fb-template-hero-controls" aria-label="${escapeHtml(labels.controls)}"><button type="button" data-hero-prev aria-label="${escapeHtml(labels.previous)}">←</button><span data-hero-status role="status" aria-live="off" data-hero-status-pattern="${escapeHtml(labels.slideStatus)}">${escapeHtml(formatLocalePattern(labels.slideStatus, { index: 1, count: slides.length }))}</span><button type="button" data-hero-next aria-label="${escapeHtml(labels.next)}">→</button>${s.autoplay?`<button type="button" data-hero-pause aria-pressed="false" data-hero-pause-label="${escapeHtml(labels.pause)}" data-hero-resume-label="${escapeHtml(labels.resume)}">${escapeHtml(labels.pause)}</button>`:''}</div>`:''}
        </div></section><style>.fb-template-hero{position:relative;min-height:var(--hero-height);color:#fff;overflow:hidden;padding:56px 24px 68px;display:flex;align-items:center;box-sizing:border-box}.fb-template-hero-images{position:absolute;inset:0;pointer-events:none;opacity:.3}.fb-template-hero-images img{position:absolute;width:100%;height:100%;object-fit:cover}.fb-template-hero-images img[hidden]{display:none}.fb-template-hero-copy{position:relative;width:100%;max-width:var(--fb-template-width,${defaultBookingPageWidth}px);margin:auto;z-index:1}.fb-template-hero h1{font-size:clamp(2rem,4.5vw,3.5rem);line-height:1.12;max-width:900px;margin:0 0 20px;letter-spacing:-.025em}.fb-template-hero-copy>p:last-child{font-size:clamp(1rem,2vw,1.15rem);max-width:640px;line-height:1.65;margin:0}.fb-template-hero-controls{position:absolute;bottom:34px;right:24px;display:flex;align-items:center;gap:12px;z-index:2}.fb-template-hero-controls button{color:#fff;background:#172033;border:1px solid #fff;border-radius:8px;padding:9px 13px;min-height:44px;cursor:pointer;font:inherit}.fb-template-hero-controls button:focus-visible{outline:3px solid #fff;outline-offset:3px}@media(max-width:600px){.fb-template-hero{min-height:var(--hero-mobile-height);padding-top:40px;padding-bottom:96px}.fb-template-hero-controls{left:24px;right:auto;font-size:.8rem}}
        .fb-template-hero-frame{width:100%;min-width:0}
        .fb-template-hero[data-split] .fb-template-hero-frame{max-width:var(--fb-template-width,${defaultBookingPageWidth}px);margin:auto;display:grid;align-items:center;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:clamp(24px,4vw,64px)}
        .fb-template-hero[data-split] .fb-template-hero-images{grid-column:2;grid-row:1;position:relative;inset:auto;pointer-events:auto;opacity:1;aspect-ratio:2/1;background:#11182733;border-radius:18px;overflow:hidden;box-shadow:0 14px 38px #0003,0 0 0 1px #ffffff24}
        .fb-template-hero[data-split] .fb-template-hero-copy{grid-column:1;grid-row:1;overflow-wrap:anywhere}
        .fb-template-hero[data-split] h1{font-size:clamp(2rem,3.6vw,3.15rem);text-wrap:balance}
        .fb-template-hero-images video{position:absolute;inset:0;object-fit:contain;width:100%;height:100%}
        .fb-template-hero-images [hidden]{display:none!important}
        .fb-template-hero[data-contain] img{object-fit:contain}
        .fb-template-hero .fb-template-hero-controls{position:static;grid-column:1/-1;justify-content:center;margin-top:16px;flex-wrap:wrap;gap:8px}
        .fb-template-hero[data-split] .fb-template-hero-controls{margin-top:0}
        @media(max-width:760px){.fb-template-hero[data-split] .fb-template-hero-frame{display:flex;flex-direction:column;gap:24px}.fb-template-hero[data-split] .fb-template-hero-images{order:1;width:100%}.fb-template-hero[data-split] .fb-template-hero-controls{order:2}.fb-template-hero[data-split]{padding:36px 20px 64px}}
        </style>`;
}
