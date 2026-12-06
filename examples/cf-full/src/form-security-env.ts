import type { createCompatApp } from '@frontbase/backend';

interface FormSecurityEnv {
    FRONTBASE_FORM_SCANNER_URL?: string;
    FRONTBASE_FORM_SCANNER_TOKEN?: string;
    FRONTBASE_FORM_TURNSTILE_SITE_KEY?: string;
    FRONTBASE_FORM_TURNSTILE_SECRET?: string;
}

export function formSecurityFromEnv(env: FormSecurityEnv | Record<string,string | undefined>): Parameters<typeof createCompatApp>[0]['formSecurity'] {
    const { FRONTBASE_FORM_SCANNER_URL, FRONTBASE_FORM_SCANNER_TOKEN,
        FRONTBASE_FORM_TURNSTILE_SITE_KEY: siteKey, FRONTBASE_FORM_TURNSTILE_SECRET: secret } = env;
    return { scannerUrl: FRONTBASE_FORM_SCANNER_URL, scannerToken: FRONTBASE_FORM_SCANNER_TOKEN,
        turnstile: siteKey && secret ? {siteKey,secret} : undefined };
}
