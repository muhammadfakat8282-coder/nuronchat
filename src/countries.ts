// Dial codes. iso is used for the flag and to guess the country from the browser language.
export type Country = { iso: string; name: string; code: string }

export const COUNTRIES: Country[] = [
  ['TJ', 'Tajikistan', '992'], ['UZ', 'Uzbekistan', '998'], ['KZ', 'Kazakhstan', '7'], ['KG', 'Kyrgyzstan', '996'],
  ['TM', 'Turkmenistan', '993'], ['AF', 'Afghanistan', '93'], ['IR', 'Iran', '98'], ['RU', 'Russia', '7'],
  ['TR', 'Türkiye', '90'], ['AE', 'United Arab Emirates', '971'], ['SA', 'Saudi Arabia', '966'], ['QA', 'Qatar', '974'],
  ['KW', 'Kuwait', '965'], ['BH', 'Bahrain', '973'], ['OM', 'Oman', '968'], ['IQ', 'Iraq', '964'],
  ['JO', 'Jordan', '962'], ['LB', 'Lebanon', '961'], ['SY', 'Syria', '963'], ['EG', 'Egypt', '20'],
  ['MA', 'Morocco', '212'], ['DZ', 'Algeria', '213'], ['TN', 'Tunisia', '216'], ['PK', 'Pakistan', '92'],
  ['IN', 'India', '91'], ['BD', 'Bangladesh', '880'], ['CN', 'China', '86'], ['JP', 'Japan', '81'],
  ['KR', 'South Korea', '82'], ['ID', 'Indonesia', '62'], ['MY', 'Malaysia', '60'], ['AZ', 'Azerbaijan', '994'],
  ['AM', 'Armenia', '374'], ['GE', 'Georgia', '995'], ['UA', 'Ukraine', '380'], ['BY', 'Belarus', '375'],
  ['DE', 'Germany', '49'], ['GB', 'United Kingdom', '44'], ['FR', 'France', '33'], ['IT', 'Italy', '39'],
  ['ES', 'Spain', '34'], ['NL', 'Netherlands', '31'], ['PL', 'Poland', '48'], ['SE', 'Sweden', '46'],
  ['CZ', 'Czechia', '420'], ['AT', 'Austria', '43'], ['CH', 'Switzerland', '41'], ['US', 'United States', '1'],
  ['CA', 'Canada', '1'], ['BR', 'Brazil', '55'], ['MX', 'Mexico', '52'], ['AU', 'Australia', '61'],
].map(([iso, name, code]) => ({ iso, name, code }))

export const flag = (iso: string) => String.fromCodePoint(...[...iso].map((c) => 0x1f1a5 + c.charCodeAt(0)))

const byLang: Record<string, string> = { tg: 'TJ', fa: 'IR', ru: 'RU', tr: 'TR', ar: 'AE', uz: 'UZ', kk: 'KZ', ky: 'KG' }
export const guessCountry = (): Country => {
  for (const l of navigator.languages || [navigator.language]) {
    const [b, r] = l.split('-')
    const iso = (r && r.length === 2 ? r.toUpperCase() : '') || byLang[b.toLowerCase()]
    const c = COUNTRIES.find((x) => x.iso === iso)
    if (c) return c
  }
  return COUNTRIES[0]
}
