/**
 * Utility functions for SSR components
 */

const htmlEntities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
};

const htmlEntity = (character: string): string => htmlEntities[character]!;

/** Escape each character once, including ampersands in pre-existing entities. */
export function escapeHtml(str: string): string {
    if (!str || typeof str !== 'string') return '';
    return /[&<>"']/.test(str) ? str.replace(/[&<>"']/g, htmlEntity) : str;
}

/**
 * Generate a unique ID
 */
export function generateId(prefix: string = 'fb'): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}
