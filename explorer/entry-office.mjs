// Official places to check visitor entry. These are discovery links, never
// evidence of a traveller's eligibility, the price, or the permitted stay.
// Resolve only a country name or code. No journey data goes into these URLs.
import { resolveCountry } from './ui/countries.mjs'

const offices = new Map()
function office(codes, title, url) {
  const portal = Object.freeze({ url, title })
  for (const code of codes.split(' ')) offices.set(code, portal)
}

office('LK', 'Sri Lanka Immigration', 'https://www.immigration.gov.lk/pages_e.php?id=14')
office('VN', 'Vietnam Immigration', 'https://evisa.gov.vn/')
office('IN', 'India Visa Online', 'https://www.indianvisaonline.gov.in/')
office('TH', 'Thai Ministry of Foreign Affairs', 'https://www.thaievisa.go.th/')
office('MY', 'Malaysian Immigration Department', 'https://www.imi.gov.my/index.php/en/main-services/visa/visa-requirement-by-country/')
office('SG', 'Singapore Immigration & Checkpoints Authority', 'https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore')
office('ID', 'Indonesia Immigration', 'https://evisa.imigrasi.go.id/')
office('MV', 'Maldives Immigration', 'https://www.immigration.gov.mv/visa/tourist-visa')

office('NP', 'Nepal Department of Immigration', 'https://immigration.gov.np/eta-visa-nepal')
office('BT', 'Bhutan Immigration Services', 'https://www.immi.gov.bt/home/')
office('BD', 'Bangladesh Visa Portal', 'https://www.visa.gov.bd/')
office('PK', 'Pakistan Online Visa System', 'https://visa.nadra.gov.pk/')
office('PH', 'Philippine Visa Portal', 'https://evisa.gov.ph/')
office('BN', 'Brunei Ministry of Foreign Affairs', 'https://www.mfa.gov.bn/Pages/Visa-Information.aspx')
office('KH', 'Cambodia Immigration', 'https://immigration.gov.kh/')
office('LA', 'Laos Department of Immigration', 'https://immigration.gov.la/en/visas')
office('MM', 'Myanmar eVisa', 'https://evisa.moip.gov.mm/')
office('HK', 'Hong Kong Immigration Department', 'https://www.immd.gov.hk/eng/services/visas/visit-transit/visit-visa-entry-permit.html')
office('MO', 'Macao Government', 'https://www.gov.mo/en/services/ps-1474/ps-1474b/')
office('CN', 'Chinese Ministry of Foreign Affairs', 'https://cs.mfa.gov.cn/lh/lhqz_149493/qzxz/202608/t20260806_11999100.html')
office('TW', 'Taiwan Bureau of Consular Affairs', 'https://www.boca.gov.tw/cp-158-250-a5a40-2.html')
office('JP', 'Japanese Ministry of Foreign Affairs', 'https://www.mofa.go.jp/j_info/visit/visa/index.html')
office('KR', 'Korea Visa Portal', 'https://www.visa.go.kr/')
office('MN', 'Mongolian eVisa', 'https://www.evisa.mn/en')
office('KZ', 'Kazakhstan Ministry of Foreign Affairs', 'https://www.gov.kz/org/mfa/activities/34747?lang=en')
office('UZ', 'Uzbekistan Ministry of Foreign Affairs', 'https://gov.uz/en/mfa/pages/o-zbekiston-respublikasi-vizasi')
office('KG', 'Kyrgyzstan eVisa', 'https://www.evisa.e-gov.kg/')
office('TJ', 'Tajikistan eVisa', 'https://www.visa.gov.tj/index.evisa.html')

office('AE', 'UAE Government', 'https://u.ae/en/information-and-services/visa-and-emirates-id/visit-visas/tourist-visa')
office('OM', 'Oman Foreign Ministry', 'https://www.fm.gov.om/en/visitors/entry-visas/')
office('QA', 'Qatar Ministry of Interior', 'https://portal.moi.gov.qa/qatarvisas/')
office('SA', 'Saudi Government', 'https://my.gov.sa/en/content/tourism')
office('BH', 'Bahrain Electronic Visa Service', 'https://www.evisa.gov.bh/')
office('KW', 'Kuwait Ministry of Interior', 'https://kuwaitvisa.moi.gov.kw/tourist-visa-instructions')
office('GE', 'Georgia Consular Services', 'https://www.geoconsul.gov.ge/en/entering-georgia')
office('AM', 'Armenian Ministry of Foreign Affairs', 'https://www.mfa.am/en/visa/')
office('AZ', 'Azerbaijan ASAN Visa', 'https://evisa.gov.az/en/conditions')
office('TR', 'Turkish Ministry of Foreign Affairs', 'https://www.mfa.gov.tr/visa-information-for-foreigners.en.mfa')

office('AT BE BG HR CZ DK EE FI FR DE GR HU IS IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE CH',
  'European Commission · Schengen visas', 'https://home-affairs.ec.europa.eu/policies/schengen/schengen-visas/applying-schengen-visa_en')

office('GB', 'UK Government', 'https://www.gov.uk/check-uk-visa')
office('IE', 'Irish Immigration Service', 'https://www.irishimmigration.ie/coming-to-visit-ireland/')
office('CY', 'Cyprus Government', 'https://www.gov.cy/en/information/visas/')
office('RS', 'Serbian Ministry of Foreign Affairs', 'https://www.mfa.gov.rs/en/citizens/travel-serbia/visa-requirements')
office('AL', 'Albanian Ministry for Europe and Foreign Affairs', 'https://punetejashtme.gov.al/en/regjimi-i-vizave-per-te-huajt/')
office('ME', 'Montenegro Government', 'https://www.gov.me/en/diplomatic-missions/embassies-and-consulates-of-montenegro')
office('RU', 'Russian Ministry of Foreign Affairs', 'https://electronic-visa.kdmid.ru/index_en.html')

office('LB', 'Lebanon General Security', 'https://www.general-security.gov.lb/en/operations/details/38')
office('IL', 'Israel Population and Immigration Authority', 'https://israel-entry.piba.gov.il/')
office('JO', 'Jordan Ministry of Tourism and Antiquities', 'https://www.mota.gov.jo/En/Pages/Visa_information')
office('EG', 'Egypt eVisa', 'https://visa2egypt.gov.eg/')
office('MU', 'Mauritius Passport and Immigration Office', 'https://passport.govmu.org/passport/?page_id=605')
office('SC', 'Seychelles Immigration', 'https://ics.gov.sc/visa-and-travel/visiting-seychelles')
office('ZA', 'South African Government', 'https://www.gov.za/services/temporary-residence/visa')
office('KE', 'Kenya Ministry of Foreign and Diaspora Affairs', 'https://mfa.go.ke/travel-to-kenya/')
office('TZ', 'Tanzania Immigration', 'https://www.immigration.go.tz/tourist-info')
office('BW', 'Government of Botswana', 'https://www.gov.bw/visa-applications/visa-application-tourism-visa')
office('RW', 'Rwanda Immigration', 'https://www.migration.gov.rw/visa-on-arrival')
office('UG', 'Uganda Immigration', 'https://www.immigration.go.ug/services/tourist-visa')
office('ZM', 'Zambia Department of Immigration', 'https://www.zambiaimmigration.gov.zm/for-visitors/')

office('FJ', 'Fiji Ministry of Immigration', 'https://www.immigration.gov.fj/visa-application')
office('AU', 'Australian Department of Home Affairs', 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-finder/visit')
office('NZ', 'Immigration New Zealand', 'https://www.immigration.govt.nz/visit/')
office('US', 'US Department of State', 'https://travel.state.gov/content/travel/en/us-visas/tourism-visit/visitor.html')
office('CA', 'Government of Canada', 'https://www.canada.ca/en/immigration-refugees-citizenship/services/visit-canada.html')
office('MX', 'Mexico National Migration Institute', 'https://www.inm.gob.mx/gobmx/word/index.php/paises-no-requieren-visa-para-mexico/')
office('JM', 'Jamaica Passport, Immigration and Citizenship Agency', 'https://www.pica.gov.jm/immigration/entry-visa-requirements/')
office('DO', 'Dominican Ministry of Foreign Affairs', 'https://servicios360.mirex.gob.do/visas/')
office('BB', 'Barbados Immigration', 'https://immigration.gov.bb/pages/visa_requirements.aspx')
office('AR', 'Argentine Ministry of Foreign Affairs', 'https://cancilleria.gob.ar/en/services/visa/tourist-visa')
office('BR', 'Brazilian Government', 'https://www.gov.br/pt-br/servicos/obter-visto-para-viajar-ao-brasil')
office('CO', 'Colombian Ministry of Foreign Affairs', 'https://cancilleria.gov.co/atencion-y-servicio-al-ciudadano/tramites-y-servicios/visa/necesito-un-visa')
office('PE', 'Peruvian Ministry of Foreign Affairs', 'https://www.gob.pe/1064-obtener-visa-para-ingresar-al-peru-visa-de-turismo')

// The airport index and ICU use slightly different names for some territories.
// Never fall back to the gateway's or the neighbouring country's rules.
const alternate = new Map([['hong kong sar', 'HK'], ['myanmar', 'MM'], ['dominican rep.', 'DO']])
export function entryOffice(country) {
  if (typeof country !== 'string' || country.length > 150) return null
  const key = alternate.get(country.trim().toLowerCase()) ?? resolveCountry(country)?.code
  return offices.get(key) ?? null
}
