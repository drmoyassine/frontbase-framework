import { getCountries, getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js/min';

const countryLists = new Map<string, ReturnType<typeof listCountries>>();
export function phoneCountries(locale:string) {
    const cached=countryLists.get(locale);
    if(cached)return cached;
    const countries=listCountries(locale);
    if(countryLists.size >= 16)countryLists.clear();
    countryLists.set(locale,countries);
    return countries;
}

function listCountries(locale: string) {
    const names = new Intl.DisplayNames([locale], {type: 'region'});
    const collator = new Intl.Collator(locale);
    return getCountries().map(code => ({
        code, label: names.of(code) ?? code, dial: getCountryCallingCode(code),
    })).sort((a, b) => collator.compare(a.label, b.label));
}

export function internationalPhone(value: string, region?: string): string | undefined {
    if (region && !isSupportedCountry(region)) return;
    const digits = value.replace(/[٠-٩۰-۹]/g, digit =>
        String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660)));
    const number = parsePhoneNumberFromString(digits, {
        defaultCountry: region && isSupportedCountry(region) ? region : undefined, extract: false,
    });
    return number?.isValid() && !number.ext ? number.number : undefined;
}
