import {editorialCoverUrlSchema} from '@frontbase/edge-core/directory/configuration';
import type {TemplatePatch} from '@frontbase/edge-core/template-policy';
import {documentStructuredData} from './document-structured-data.js';

export function publicImage(value:unknown,canonical:string):string|undefined {
    if(typeof value!=='string'||!value.trim())return;
    try{
        const url=new URL(value,canonical);
        if(editorialCoverUrlSchema.safeParse(url.href).success)return url.href;
    }catch{/* An invalid optional image does not prevent the page from rendering. */}
}

/** All inputs are from the rendered page's authorized projection. */
export function resolveLiveDocumentSeo(values:TemplatePatch,record:Record<string,unknown>,
    fallback:{title:string;description?:string},canonical:string,locale:string,siteImage?:string) {
    const title=values.title||String(record.title??fallback.title);
    const description=values.description||String(record.summary??fallback.description??'');
    const override=publicImage(values.image,canonical);
    const cover=publicImage(record.cover,canonical);
    const image=override??cover??publicImage(siteImage,canonical);
    return {title,description,canonical,locale,structuredData:documentStructuredData(values,{title,description,canonical,locale,image}),socialTitle:values.socialTitle||title,
        socialDescription:values.socialDescription||description,image:image??'',
        imageAlt:!override&&cover&&typeof record.coverAlt==='string'?record.coverAlt:undefined};
}
