/**
 * Footer Component
 * 
 * Page footer with links, social icons, and copyright.
 */

import { renderSocialIcon } from '../lib/socialIcon.js';
import { escapeHtml } from '../lib/utils.js';
import type { StylesData } from '../lib/styles.js';
import { stylesDataToCSS } from '../lib/styles.js';

export interface FooterLink {
    text: string;
    href: string;
}

export interface FooterColumn {
    title: string;
    links: FooterLink[];
}

export interface SocialLink {
    icon: 'facebook' | 'twitter' | 'instagram' | 'linkedin' | 'youtube' | 'github' | 'discord' | 'tiktok' | 'reddit' | 'threads' | 'twitch' | 'pinterest' | 'snapchat';
    href: string;
}

export interface FooterProps {
    logoHref?: string;
    themeSurface?: boolean;
    contentMaxWidth?: number;
    logo?: string;
    logoText?: string;
    description?: string;
    columns?: FooterColumn[];
    socials?: SocialLink[];
    copyright?: string;
    hideOnMobile?: boolean;
    hideOnDesktop?: boolean;
    mobileColumns?: 1 | 2 | 3;
}

export function renderFooter(
    id: string,
    props: FooterProps,
    stylesData?: StylesData
): string {
    const footerClasses = [
        'fb-footer',
        'border-t',
        'w-full', 'max-w-full', 'overflow-x-hidden',
        props.hideOnMobile ? 'hidden md:block' : '',
        props.hideOnDesktop ? 'md:hidden' : '',
    ].filter(Boolean).join(' ');

    const inlineStyles = stylesData ? stylesDataToCSS(stylesData) : '';

    // Logo
    const logoHtml = props.logo
        ? `<img src="${escapeHtml(props.logo)}" alt="${escapeHtml(props.logoText || 'Logo')}" class="h-8" />`
        : (props.logoText ? `<span class="text-xl font-bold">${escapeHtml(props.logoText)}</span>` : '');

    // Description
    const descriptionHtml = props.description
        ? `<p class="text-muted-foreground mt-4 max-w-xs">${escapeHtml(props.description)}</p>`
        : '';

    // Social links
    const socialsHtml = (props.socials || []).map(social => `
        <a href="${escapeHtml(social.href)}" aria-label="${escapeHtml(social.icon)}" class="text-muted-foreground hover:text-foreground transition-colors" target="_blank" rel="noopener noreferrer">
            ${renderSocialIcon(social.icon)}
        </a>
    `).join('');

    // Columns
    const columnsHtml = (props.columns || []).map(column => `
        <div>
            <h4 class="font-semibold mb-4">${escapeHtml(column.title)}</h4>
            <ul class="space-y-2">
                ${column.links.map(link => `
                    <li><a href="${escapeHtml(link.href)}" class="text-muted-foreground hover:text-foreground transition-colors">${escapeHtml(link.text)}</a></li>
                `).join('')}
            </ul>
        </div>
    `).join('');

    // Copyright
    const year = new Date().getFullYear();
    const copyrightText = props.copyright || `© ${year} All rights reserved.`;

    // SAFELIST PATTERN: Explicit class mapping to prevent Tailwind CSS purging
    // Dynamic classes like `grid-cols-${var}` are invisible to Tailwind's build
    const mobileColsClass: Record<number, string> = {
        1: 'grid-cols-1',
        2: 'grid-cols-2',
        3: 'grid-cols-3',
    };
    const gridColsClass = mobileColsClass[props.mobileColumns || 1] || 'grid-cols-1';

    return `
        <footer id="${id}" class="${footerClasses}" style="${inlineStyles}"${props.themeSurface?' data-fb-theme-surface':''}>
            <div class="container mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16"${typeof props.contentMaxWidth==='number'&&props.contentMaxWidth>=320&&props.contentMaxWidth<=2000?` style="max-width: ${props.contentMaxWidth}px;"`:''}>
                <div class="flex flex-col gap-8 md:flex-row md:flex-wrap md:justify-between">
                    <!-- Brand -->
                    <div class="flex-shrink-0 max-w-sm">
                        <a href="${escapeHtml(props.logoHref??'/')}" class="inline-flex items-center">${logoHtml}</a>
                        ${descriptionHtml}
                        ${socialsHtml ? `<div class="flex gap-4 mt-6">${socialsHtml}</div>` : ''}
                    </div>
                    
                    <!-- Link Columns -->
                    <div class="grid ${gridColsClass} gap-6 sm:grid-cols-2 md:grid-cols-3 lg:flex lg:gap-12">
                        ${columnsHtml}
                    </div>
                </div>
                
                <!-- Copyright -->
                <div class="border-t mt-12 pt-8 text-center text-muted-foreground text-sm">
                    ${escapeHtml(copyrightText)}
                </div>
            </div>
        </footer>
    `.trim();
}
