import {teamActivationUrl} from './email/transactional.js';
import {projectBrand} from './site-media.js';

const escape=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

// Share previews must be public, generic to the workspace and independent of any invitation.
export function teamPreview(shell:string,origin?:string,siteName?:string){
    const page=teamActivationUrl(origin);
    const host=page?new URL(page).hostname:'';
    const title=escape('Team invitation'+(host?' · '+(siteName?.trim().slice(0,90)||host):''));
    const description='Activate your workspace account. This invitation is private and expires after 24 hours.';
    const logo=page?projectBrand('_root',{},page).logoUrl:undefined;
    const image=page&&logo&&logo.startsWith(new URL(page).origin+'/')?escape(logo):undefined;
    const tags=[
        '<title>'+title+'</title>',
        '<meta name="robots" content="noindex,nofollow,noarchive">',
        '<meta name="description" content="'+description+'">',
        '<meta property="og:title" content="'+title+'">',
        '<meta property="og:type" content="website">',
        '<meta property="og:description" content="'+description+'">',
        '<meta name="twitter:card" content="summary">',
        '<meta name="twitter:title" content="'+title+'">',
        '<meta name="twitter:description" content="'+description+'">',
        ...(image?['<meta property="og:image" content="'+image+'">','<meta name="twitter:image" content="'+image+'">']:[])
    ];
    return shell.replace(/<title>[^<]*<\/title>|<meta\s+(?:name|property)=["'](?:twitter:[^"']+|og:[^"']+|robots|description|author)["'][^>]*>/gi,'')
        .replace(/<\/head>/i,()=>tags.join('\n')+'</head>');
}
