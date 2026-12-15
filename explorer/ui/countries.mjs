// Offline region index from macOS ICU. Each pair is alpha-2 followed by
// alpha-3. Include ICU's Kosovo entry and keep country names in the OS locale data.
const pairs = `
ADAND AEARE AFAFG AGATG AIAIA ALALB AMARM AOAGO AQATA ARARG ASASM ATAUT AUAUS AWABW AXALA AZAZE
BABIH BBBRB BDBGD BEBEL BFBFA BGBGR BHBHR BIBDI BJBEN BLBLM BMBMU BNBRN BOBOL BQBES BRBRA BSBHS BTBTN BVBVT BWBWA BYBLR BZBLZ
CACAN CCCCK CDCOD CFCAF CGCOG CHCHE CICIV CKCOK CLCHL CMCMR CNCHN COCOL CRCRI CUCUB CVCPV CWCUW CXCXR CYCYP CZCZE
DEDEU DJDJI DKDNK DMDMA DODOM DZDZA ECECU EEEST EGEGY EHESH ERERI ESESP ETETH FIFIN FJFJI FKFLK FMFSM FOFRO FRFRA
GAGAB GBGBR GDGRD GEGEO GFGUF GGGGY GHGHA GIGIB GLGRL GMGMB GNGIN GPGLP GQGNQ GRGRC GSSGS GTGTM GUGUM GWGNB GYGUY
HKHKG HMHMD HNHND HRHRV HTHTI HUHUN IDIDN IEIRL ILISR IMIMN ININD IOIOT IQIRQ IRIRN ISISL ITITA JEJEY JMJAM JOJOR JPJPN
KEKEN KGKGZ KHKHM KIKIR KMCOM KNKNA KPPRK KRKOR KWKWT KYCYM KZKAZ LALAO LBLBN LCLCA LILIE LKLKA LRLBR LSLSO LTLTU LULUX LVLVA LYLBY
MAMAR MCMCO MDMDA MEMNE MFMAF MGMDG MHMHL MKMKD MLMLI MMMMR MNMNG MOMAC MPMNP MQMTQ MRMRT MSMSR MTMLT MUMUS MVMDV MWMWI MXMEX MYMYS MZMOZ
NANAM NCNCL NENER NFNFK NGNGA NINIC NLNLD NONOR NPNPL NRNRU NUNIU NZNZL OMOMN PAPAN PEPER PFPYF PGPNG PHPHL PKPAK PLPOL PMSPM PNPCN PRPRI PSPSE PTPRT PWPLW PYPRY
QAQAT REREU ROROU RSSRB RURUS RWRWA SASAU SBSLB SCSYC SDSDN SESWE SGSGP SHSHN SISVN SJSJM SKSVK SLSLE SMSMR SNSEN SOSOM SRSUR SSSSD STSTP SVSLV SXSXM SYSYR SZSWZ
TCTCA TDTCD TFATF TGTGO THTHA TJTJK TKTKL TLTLS TMTKM TNTUN TOTON TRTUR TTTTO TVTUV TWTWN TZTZA UAUKR UGUGA UMUMI USUSA UYURY UZUZB
VAVAT VCVCT VEVEN VGVGB VIVIR VNVNM VUVUT WFWLF WSWSM XKXKK YEYEM YTMYT ZAZAF ZMZMB ZWZWE
`.trim().split(/\s+/)

const aliases = {
  AE: ['UAE', 'Emirates', 'Emirati', 'الإمارات العربية المتحدة'],
  AU: ['Australian'], BD: ['Bangladeshi'], BO: ['Plurinational State of Bolivia'],
  BR: ['Brasil'], CA: ['Canadian'], CD: ['DR Congo', 'DRC', 'Democratic Republic of the Congo'],
  CG: ['Republic of the Congo'], CH: ['Schweiz', 'Suisse'], CI: ['Ivory Coast'],
  CN: ['China', 'PRC', "People’s Republic of China"], CV: ['Cape Verde', 'Cabo Verde'],
  CZ: ['Czech Republic'], DE: ['Deutschland', 'German'], ES: ['España'],
  GB: ['UK', 'Britain', 'Great Britain', 'British', 'United Kingdom of Great Britain and Northern Ireland'],
  HK: ['Hong Kong'], IN: ['Indian', 'Bharat', 'भारत'], IT: ['Italia'],
  JP: ['日本'], KR: ['Republic of Korea'], LA: ['Lao PDR'], LK: ['Sri Lankan'],
  MK: ['Macedonia'], MM: ['Burma'], MO: ['Macao', 'Macau'], NL: ['Holland', 'Nederland'],
  PH: ['Filipino'], PK: ['Pakistani'], PS: ['Palestine', 'State of Palestine'],
  RU: ['Russian Federation'], SA: ['KSA', 'Kingdom of Saudi Arabia'], SZ: ['Swaziland'],
  TL: ['East Timor'], TR: ['Turkey', 'Türkiye'], US: ['United States of America', 'America', 'American'],
  VA: ['Holy See'], VN: ['Viet Nam'], XK: ['Kosovo', 'XKX']
}
// City terms are suggestions only. Never infer passport or residence from a city.
const hints = { AE: ['Dubai','Abu Dhabi','Sharjah'], GB: ['England','Scotland','Wales','Northern Ireland'] }
const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
const localized = new Intl.DisplayNames(globalThis.navigator?.language || 'en', { type:'region', fallback:'none' })
const fold = text => text.toLowerCase().normalize('NFD')
  .replace(/\p{M}+/gu, '').replace(/&/g, 'and').replace(/[\s.,()'’\-]+/g,'')
const exact = new Map()

export const countries = pairs.map(pair => {
  const code = pair.slice(0,2), alpha3 = pair.slice(2)
  const name = names.of(code) || aliases[code]?.[0] || code
  const terms = [name, code, alpha3, localized.of(code), ...(aliases[code] || [])].filter(Boolean).map(fold)
  const country = { code, alpha3, name, terms, hints: (hints[code] || []).map(fold) }
  for (const term of terms) exact.set(term,country)
  return country
}).sort((a,b) => a.name.localeCompare(b.name, 'en'))

// Partial input is never silently accepted on submit.
export function resolveCountry(value) {
  return typeof value === 'string' ? exact.get(fold(value)) : undefined
}
export function findCountries(value) {
  if (!value.trim()) return countries
  const query = fold(value)
  if (!query) return []
  const buckets = [[],[],[],[],[]]
  for (const country of countries) {
    const { terms, hints } = country
    if (terms.includes(query)) buckets[0].push(country)
    else if (terms[0].startsWith(query)) buckets[1].push(country)
    else if (query.length > 1 && terms.some(term => term.startsWith(query))) buckets[2].push(country)
    else if (terms.some(term => term.includes(query))) buckets[3].push(country)
    else if (query.length > 1 && hints.some(term => term.startsWith(query))) buckets[4].push(country)
  }
  return buckets.flat()
}
